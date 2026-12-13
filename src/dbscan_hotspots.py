"""Haversine DBSCAN and measured-footprint analysis for PakConnect."""

from pathlib import Path
from time import perf_counter

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import minimum_spanning_tree
from sklearn.cluster import DBSCAN
from sklearn.metrics import DistanceMetric, adjusted_rand_score
from sklearn.neighbors import BallTree

from .spatial_adaptive import adaptive_tiles
from .spatial_aggregation import AREA_CRS, CATEGORIES, METRICS

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "Datasets"
PROCESSED = DATA / "processed"
OUTPUT = PROCESSED / "dbscan_hotspots"
KEYS = ["quadkey", "quarter"]
CHILD_KEYS = ["source_quadkey", "quarter"]
LOWER = "Lower Network Performance"
HIGHER = "Higher Network Performance"
EARTH_RADIUS_KM = 6371.0088
ELIGIBLE = ["Low", "Moderate", "Higher"]


def coordinates(units):
    """Validate centroid coordinates and return latitude/longitude in radians."""
    values = units[["centroid_lat", "centroid_lon"]].to_numpy(dtype=float)
    if not np.isfinite(values).all() or (np.abs(values) > [90, 180]).any():
        raise ValueError("Invalid centroid coordinates.")
    return np.radians(values)


def read_units(path):
    units = gpd.read_parquet(path)
    if (units.empty or units.crs is None or units.crs.to_epsg() != 4326
            or units[KEYS].isna().any().any() or units.duplicated(KEYS).any()
            or units.quarter.nunique() != 1
            or not units.geom_type.isin(["Polygon", "MultiPolygon"]).all()
            or not (units.geometry.is_valid & ~units.geometry.is_empty).all()):
        raise ValueError(f"Invalid tile keys, geometries or CRS in {path}.")
    coordinates(units)
    return units


def attach_profiles(units, path):
    profiles = pd.read_csv(path, dtype={key: str for key in KEYS})
    result = units.merge(profiles[KEYS + ["network_profile"]], on=KEYS, how="left",
                         validate="one_to_one", indicator=True)
    allowed = result.observation_reliability.isin(ELIGIBLE)
    threshold = result.tests.ge(5) & result.devices_upper_bound.ge(3)
    if (not allowed.equals(threshold) or not result._merge.eq("both").equals(allowed)
            or len(profiles) != int(allowed.sum())
            or not result.loc[allowed, "network_profile"].isin([LOWER, HIGHER]).all()):
        raise ValueError(f"Profile assignments do not match Low-or-above eligible units: {path}")
    return result.drop(columns="_merge").set_index(KEYS, drop=False)


def load_inputs():
    fixed = attach_profiles(read_units(PROCESSED / "zoom15_eda/pakistan_telecom.parquet"),
                            PROCESSED / "adaptive_sampling/kmeans_fixed_zoom15_profiles.csv")
    adaptive = attach_profiles(read_units(PROCESSED / "adaptive_sampling/adaptive_units.parquet"),
                               PROCESSED / "adaptive_sampling/kmeans_network_profiles.csv")
    original = read_units(PROCESSED / "pakistan_telecom.parquet")
    source = read_units(DATA / "ookla_pakistan.parquet")
    if not fixed.zoom_level.eq(15).all() or not original.zoom_level.eq(16).all():
        raise ValueError("Expected fixed zoom-15 and original zoom-16 datasets.")
    if set(fixed.quarter) != set(adaptive.quarter) or set(fixed.quarter) != set(original.quarter):
        raise ValueError("Mismatched quarter.")
    if original.pakistan_geometry.crs != original.crs or not (
        original.pakistan_geometry.is_valid & ~original.pakistan_geometry.is_empty
    ).all():
        raise ValueError("Invalid Pakistan-clipped child geometry.")
    rebuilt, crosswalk = adaptive_tiles(source)
    columns = ["tests", "measured_child_tiles", "observation_reliability"]
    pd.testing.assert_frame_equal(rebuilt.set_index(KEYS)[columns].sort_index(),
                                  adaptive[columns].sort_index())
    children = original.rename(columns={"quadkey": "source_quadkey"}).set_geometry("pakistan_geometry")
    crosswalk = crosswalk.rename(columns={"quadkey": "adaptive_key"})
    children = children.merge(crosswalk, on=CHILD_KEYS, validate="one_to_one")
    if len(children) != len(original) or len(children) != len(source) or not (
        children.tests.eq(children.source_tests).all()
    ):
        raise ValueError("Child lineage differs from the source.")
    children["fixed_key"] = children.source_quadkey.str[:15]
    for parent, field in [(fixed, "fixed_key"), (adaptive, "adaptive_key")]:
        parent_tests = children.groupby([field, "quarter"]).tests.sum().rename_axis(KEYS)
        pd.testing.assert_series_equal(parent_tests.sort_index(), parent.tests.sort_index())
    districts = gpd.read_file(DATA / "geoBoundaries-PAK-ADM2.geojson").to_crs(4326)
    if not districts.geometry.is_valid.all() or not districts.shapeID.is_unique:
        raise ValueError("Expected valid local districts with unique shape IDs.")
    return fixed, adaptive, children, districts


def fit_candidate(coordinates_rad, epsilon_km, min_samples):
    """Return DBSCAN labels and core membership for the candidate observations."""
    if not len(coordinates_rad):
        return np.array([], dtype=int), np.array([], dtype=bool)
    fitted = DBSCAN(eps=epsilon_km / EARTH_RADIUS_KM, min_samples=min_samples,
                    metric="haversine", algorithm="ball_tree").fit(coordinates_rad)
    core = np.zeros(len(coordinates_rad), dtype=bool)
    core[fitted.core_sample_indices_] = True
    return fitted.labels_, core


def dbcv(coordinates_rad, labels):
    """DBCV with Haversine distances, dimension 2 and cluster-wise MSTs.

    Exclude noise from trees and retain it in the weighting denominator.
    Sparseness uses all MST edges when the internal tree has no edges.
    Return NaN for degenerate solutions or duplicate clustered coordinates.
    """
    groups, sizes = np.unique(labels[labels >= 0], return_counts=True)
    if len(groups) < 2 or sizes.min() < 3 or sizes.max() > 1800:
        return np.nan
    distance_metric = DistanceMetric.get_metric("haversine")
    trees = []
    for group in groups:
        points = coordinates_rad[labels == group]
        distance = distance_metric.pairwise(points)
        np.fill_diagonal(distance, np.inf)
        if (distance == 0).any():
            return np.nan
        core = np.mean(distance ** -2, axis=1) * len(points) / (len(points) - 1)
        core = core ** -.5
        mutual = np.maximum(np.maximum(distance, core[:, None]), core)
        np.fill_diagonal(mutual, 0)
        tree = minimum_spanning_tree(csr_matrix(mutual)).tocoo()
        internal = np.bincount(np.r_[tree.row, tree.col], minlength=len(points)) > 1
        edges = internal[tree.row] & internal[tree.col]
        sparsity = tree.data[edges].max() if edges.any() else tree.data.max()
        trees.append((points[internal], core[internal], sparsity))
    internal_points = np.concatenate([points for points, _, _ in trees])
    internal_core = np.concatenate([core for _, core, _ in trees])
    cluster_ids = np.repeat(np.arange(len(trees)), [len(points) for points, _, _ in trees])
    separation_matrix = np.full((len(trees), len(trees)), np.inf)
    for start in range(0, len(internal_points), 128):
        block = slice(start, start + 128)
        distances = distance_metric.pairwise(internal_points[block], internal_points)
        np.maximum(distances, internal_core[block, None], out=distances)
        np.maximum(distances, internal_core, out=distances)
        np.minimum.at(separation_matrix, (cluster_ids[block, None], cluster_ids[None, :]), distances)
    np.fill_diagonal(separation_matrix, np.inf)
    separation = separation_matrix.min(axis=1)
    sparsity = np.array([tree[2] for tree in trees])
    validity = (separation - sparsity) / np.maximum(separation, sparsity)
    return float(np.dot(sizes, validity) / len(labels))


def evaluate_grid(rad, epsilons, minimums):
    rows, configurations = [], {}
    for epsilon in epsilons:
        for minimum in minimums:
            started = perf_counter()
            labels, core = fit_candidate(rad, epsilon, minimum)
            runtime = perf_counter() - started
            active = labels >= 0
            _, sizes = np.unique(labels[active], return_counts=True)
            dbcv_started = perf_counter()
            score = dbcv(rad, labels)
            rows.append({
                "epsilon_km": epsilon, "min_samples": minimum,
                "hotspots": len(sizes), "noise_points": int((~active).sum()),
                "noise_pct": 100 * (~active).mean(), "clustered_points": int(active.sum()),
                "clustered_pct": 100 * active.mean(), "core_points": int(core.sum()),
                "border_points": int((active & ~core).sum()),
                "min_cluster_size": sizes.min() if sizes.size else np.nan,
                "median_cluster_size": np.median(sizes) if sizes.size else np.nan,
                "max_cluster_size": sizes.max() if sizes.size else np.nan,
                "largest_cluster_share_pct": 100 * sizes.max() / active.sum() if sizes.size else np.nan,
                "dbcv": score, "dbcv_status": "computed" if np.isfinite(score) else
                    ("fewer than two clusters" if sizes.size < 2 else "size or duplicate-coordinate guard"),
                "fit_seconds": runtime, "dbcv_seconds": perf_counter() - dbcv_started,
            })
            configurations[(epsilon, minimum)] = (labels, core)
    return pd.DataFrame(rows), configurations


def assign_hotspots(fixed, candidates, labels, core):
    found = pd.DataFrame({"dbscan_label": labels,
                          "dbscan_role": np.where(labels < 0, "noise", np.where(core, "core", "border"))},
                         index=candidates.index)
    result = fixed.join(found, validate="one_to_one")
    result["dbscan_label"] = result.dbscan_label.astype("Int64")
    result["hotspot_member"] = result.dbscan_label.ge(0).fillna(False).astype(bool)
    result["hotspot_id"] = result.dbscan_label.where(result.hotspot_member).map(
        lambda label: f"PK-{int(label) + 1:03d}", na_action="ignore"
    )
    result["evidence_status"] = np.select(
        [result.hotspot_member, result.dbscan_role.eq("noise"), result.network_profile.eq(HIGHER)],
        ["Lower-performing hotspot member", "Lower-performing DBSCAN noise point",
         "Higher-performing qualifying unit"], default="Insufficient measurement evidence",
    )
    return result


def child_labels(children, candidates, labels, parent_key):
    """Attach cluster labels to original measured children for comparisons."""
    index = pd.MultiIndex.from_frame(children[[parent_key, "quarter"]])
    return pd.Series(labels, index=candidates.index).reindex(index).to_numpy(dtype=float)


def measured_totals(children):
    return {
        "original_measured_tiles": len(children),
        "measured_area_km2": children.pakistan_area_km2.sum(),
        "population": children.population.sum(min_count=1),
    }


def footprint_statistics(units, children, districts, national_population):
    members = units.loc[units.hotspot_member].reset_index(drop=True)
    measured = children.merge(members[["quadkey", "quarter", "hotspot_id"]].rename(
        columns={"quadkey": "fixed_key"}), on=["fixed_key", "quarter"], validate="many_to_one")
    reference = units.loc[units.network_profile.notna(), METRICS].median()
    polygons, summaries, district_rows = [], [], []
    for hotspot, group in members.groupby("hotspot_id"):
        tiles = measured.loc[measured.hotspot_id.eq(hotspot)]
        polygon = shapely.union_all(tiles.geometry.array)
        polygons.append({"hotspot_id": hotspot, "geometry": polygon})
        summary = {"hotspot_id": hotspot, "clustered_units": len(group),
                   "tests": int(group.tests.sum()), "median_tests": group.tests.median(),
                   "devices_lower_bound": int(group.devices_lower_bound.max()),
                   "devices_upper_bound": int(group.devices_upper_bound.sum()),
                   **measured_totals(tiles)}
        summary["population_missing_children"] = int(tiles.population.isna().sum())
        summary["valid_data_area_pct"] = 100 * np.average(
            tiles.population_valid_area_fraction.fillna(0), weights=tiles.pakistan_area_km2
        )
        summary["population_density"] = summary["population"] / summary["measured_area_km2"]
        summary["national_population_pct"] = 100 * summary["population"] / national_population
        for metric in METRICS:
            values = group[metric].dropna()
            summary[f"{metric}_median"] = values.median()
            summary[f"{metric}_mean"] = values.mean()
            summary[f"{metric}_iqr"] = values.quantile(.75) - values.quantile(.25)
            summary[f"{metric}_test_weighted"] = np.average(values, weights=group.loc[values.index, "tests"])
            summary[f"{metric}_delta_vs_reference_median"] = values.median() - reference[metric]
        for category, count in group.observation_reliability.value_counts().reindex(CATEGORIES, fill_value=0).items():
            summary[f"reliability_{category.lower().replace(' ', '_')}"] = int(count)
        summaries.append(summary)
        for (district_id, name), subset in tiles.groupby(["district_id", "district_name"], dropna=False):
            district_rows.append({"hotspot_id": hotspot, "district_id": district_id, "district_name": name,
                                  **measured_totals(subset)})
    footprints = gpd.GeoDataFrame(polygons, geometry="geometry", crs=4326)
    projected = footprints.to_crs(AREA_CRS)
    center = projected.centroid.to_crs(4326)
    district_equal = districts.to_crs(AREA_CRS)
    left, right = district_equal.sindex.query(projected.geometry, predicate="intersects")
    overlap = shapely.area(shapely.intersection(projected.geometry.array[left], district_equal.geometry.array[right]))
    positive = overlap > 0
    intersections = pd.DataFrame({
        "hotspot_id": footprints.hotspot_id.to_numpy()[left[positive]],
        "districts_intersected": districts.shapeName.to_numpy()[right[positive]],
        "regions_intersected": districts.ADM1_NAME.to_numpy()[right[positive]],
    })
    regions = intersections.groupby("hotspot_id").agg(lambda values: " | ".join(sorted(set(values))))
    summary = pd.DataFrame(summaries).merge(
        footprints[["hotspot_id"]].assign(centroid_lon=center.x, centroid_lat=center.y,
                                          union_area_km2=projected.area / 1e6),
        on="hotspot_id", validate="one_to_one",
    ).join(regions, on="hotspot_id", validate="one_to_one")
    return summary, footprints.merge(summary, on="hotspot_id", validate="one_to_one"), measured, pd.DataFrame(district_rows)

def neighbourhood_statistics(members, reference, epsilon_km):
    """Union radius searches around hotspot centroids across three buffers."""
    radians = coordinates(reference)
    tree = BallTree(radians, metric="haversine")
    is_lower = reference.network_profile.eq(LOWER).to_numpy()
    national_share = is_lower.mean()
    rows = []
    for hotspot, group in members.groupby("hotspot_id"):
        middle_lat, middle_lon = group[["centroid_lat", "centroid_lon"]].mean()
        local_crs = (f"+proj=aeqd +lat_0={middle_lat} +lon_0={middle_lon} "
                     f"+R={EARTH_RADIUS_KM * 1000} +units=m +no_defs")
        projected = gpd.GeoSeries(gpd.points_from_xy(group.centroid_lon, group.centroid_lat),
                                  crs=4326).to_crs(local_crs)
        for radius in [epsilon_km / 2, epsilon_km, epsilon_km * 2]:
            nearby = tree.query_radius(coordinates(group), r=radius / EARTH_RADIUS_KM)
            indices = np.unique(np.concatenate(nearby))
            if len(indices) < len(group) or not group.index.isin(reference.iloc[indices].index).all():
                raise ValueError("Neighbourhood omitted hotspot members.")
            lower = int(is_lower[indices].sum())
            share = lower / len(indices)
            area_km2 = shapely.area(shapely.union_all(projected.buffer(radius * 1000).array)) / 1e6
            row = {"hotspot_id": hotspot, "buffer_km": radius, "qualifying_units": len(indices),
                   "lower_units": lower, "higher_units": len(indices) - lower,
                   "local_lower_share": share, "national_lower_share": national_share,
                   "concentration_ratio": share / national_share, "buffer_area_km2": area_km2,
                   "qualifying_units_per_km2": len(indices) / area_km2}
            for category, count in reference.iloc[indices].observation_reliability.value_counts().reindex(
                CATEGORIES, fill_value=0
            ).items():
                row[f"reliability_{category.lower().replace(' ', '_')}"] = int(count)
            rows.append(row)
    return pd.DataFrame(rows)


def sensitivity_row(name, candidates, labels, children, parent_key, baseline, epsilon, minimum):
    """Measure membership, footprint overlap, and label agreement on a shared grid."""
    child_clusters = child_labels(children, candidates, labels, parent_key)
    baseline_active, candidate_active = baseline >= 0, child_clusters >= 0
    shared = np.isfinite(baseline) & np.isfinite(child_clusters)
    jointly_clustered = baseline_active & candidate_active
    either = baseline_active | candidate_active
    area = children.pakistan_area_km2
    hotspot_matches = pd.crosstab(baseline[jointly_clustered], child_clusters[jointly_clustered])
    if not hotspot_matches.empty:
        baseline_sizes = pd.Series(baseline[baseline_active]).value_counts()
        candidate_sizes = pd.Series(child_clusters[candidate_active]).value_counts()
        union_sizes = (baseline_sizes.reindex(hotspot_matches.index).to_numpy()[:, None]
                       + candidate_sizes.reindex(hotspot_matches.columns).to_numpy() - hotspot_matches.to_numpy())
        best = (hotspot_matches / union_sizes).max(axis=1).reindex(baseline_sizes.index, fill_value=0)
        max_persistence = best.to_dict()
    else:
        max_persistence = {}
    return {
        "scenario": name, "epsilon_km": epsilon, "min_samples": minimum,
        "input_units": len(labels), "hotspots": len(np.unique(labels[labels >= 0])),
        "noise_pct": 100 * (labels == -1).mean() if len(labels) else np.nan,
        **measured_totals(children.loc[candidate_active]),
        "shared_candidate_children": int(shared.sum()),
        "membership_jaccard": jointly_clustered.sum() / either.sum() if either.any() else np.nan,
        "measured_footprint_jaccard": area[jointly_clustered].sum() / area[either].sum() if either.any() else np.nan,
        "ari_shared_candidates_noise_as_label": adjusted_rand_score(
            baseline[shared], child_clusters[shared]) if shared.sum() > 1 else np.nan,
        "ari_jointly_clustered": adjusted_rand_score(
            baseline[jointly_clustered], child_clusters[jointly_clustered]) if jointly_clustered.sum() > 1 else np.nan,
    }, child_clusters, max_persistence


def validate_outputs(units, fixed, candidates, footprints, summary, measured, neighbourhoods, reference):
    """Check eligibility, membership, topology, conservation, and local denominators."""
    member = units.hotspot_member
    noise = units.dbscan_role.eq("noise")
    is_candidate = units.index.isin(candidates.index)
    measured_selected = units.loc[member]
    left, right = footprints.sindex.query(footprints.geometry, predicate="intersects")
    pair = left < right
    overlap = shapely.relate_pattern(footprints.geometry.array[left[pair]],
                                     footprints.geometry.array[right[pair]], "2********")
    reliability_columns = [f"reliability_{name.lower().replace(' ', '_')}" for name in CATEGORIES]
    records = {
        "preserved_all_fixed_units": len(units) == len(fixed) and units.index.equals(fixed.index),
        "unique_unit_keys": units.index.is_unique,
        "valid_geometries": (units.geometry.is_valid & ~units.geometry.is_empty).all()
                            and (footprints.geometry.is_valid & ~footprints.geometry.is_empty).all(),
        "wgs84_geometries": units.crs.to_epsg() == footprints.crs.to_epsg() == 4326,
        "centroid_coordinates_valid": len(coordinates(units)) == len(units),
        "only_eligible_lower_units_labelled": np.array_equal(units.dbscan_label.notna(), is_candidate)
            and measured_selected.network_profile.eq(LOWER).all()
            and measured_selected.observation_reliability.isin(ELIGIBLE).all(),
        "noise_and_membership_consistent": units.dbscan_label.eq(-1).fillna(False).astype(bool).equals(noise)
            and units.dbscan_label.ge(0).fillna(False).astype(bool).equals(member)
            and units.hotspot_id.notna().equals(member)
            and units.dbscan_role.isin(["core", "border"]).equals(member),
        "status_labels_consistent": units.evidence_status.eq("Lower-performing hotspot member").equals(member)
            and units.evidence_status.eq("Lower-performing DBSCAN noise point").equals(noise)
            and units.evidence_status.eq("Higher-performing qualifying unit").equals(units.network_profile.eq(HIGHER))
            and units.evidence_status.eq("Insufficient measurement evidence").equals(units.network_profile.isna()),
        "no_duplicate_measured_children": not measured.duplicated(CHILD_KEYS).any() and not overlap.any(),
        "hotspot_unit_count_conserved": int(summary.clustered_units.sum()) == int(member.sum()),
        "child_count_conserved": len(measured) == int(measured_selected.measured_child_tiles.sum())
            == int(summary.original_measured_tiles.sum()),
        "test_counts_conserved": int(measured.tests.sum()) == int(measured_selected.tests.sum())
            == int(summary.tests.sum()),
        "measured_area_conserved": np.allclose(summary.measured_area_km2, summary.union_area_km2, rtol=1e-6, atol=1e-7)
            and np.isclose(summary.measured_area_km2.sum(), measured.pakistan_area_km2.sum()),
        "population_conserved": np.isclose(summary.population.sum(), measured.population.sum()),
        "neighbourhood_counts_consistent": (
            neighbourhoods.lower_units + neighbourhoods.higher_units == neighbourhoods.qualifying_units
        ).all() and neighbourhoods[reliability_columns].sum(axis=1).eq(neighbourhoods.qualifying_units).all(),
        "concentration_denominators_correct": np.allclose(neighbourhoods.local_lower_share,
            neighbourhoods.lower_units / neighbourhoods.qualifying_units)
            and np.allclose(neighbourhoods.national_lower_share, reference.network_profile.eq(LOWER).mean())
            and np.allclose(neighbourhoods.concentration_ratio,
                            neighbourhoods.local_lower_share / neighbourhoods.national_lower_share),
    }
    failed = [name for name, passed in records.items() if not passed]
    if failed:
        raise ValueError(f"DBSCAN output validation failed: {failed}")
    return dict.fromkeys(records, True)
