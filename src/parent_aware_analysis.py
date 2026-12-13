"""Measured-footprint reporting for the parent-aware DBSCAN experiment."""

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from sklearn.metrics import adjusted_rand_score
from sklearn.neighbors import BallTree

from . import dbscan_hotspots as db
from .spatial_aggregation import AREA_CRS, CATEGORIES, METRICS


def dbcv_sample(rad, labels, sample, min_cluster_size=3):
    """Point-based DBCV on induced sample labels; tiny groups become noise."""
    sampled = labels[sample].copy()
    groups, sizes = np.unique(sampled[sampled >= 0], return_counts=True)
    sampled[np.isin(sampled, groups[sizes < min_cluster_size])] = -1
    return {
        "sampled_point_dbcv": db.dbcv(rad[sample], sampled),
        "dbcv_sample_points": len(sample),
        "dbcv_clusters_scored": len(np.unique(sampled[sampled >= 0])),
    }


def summarize(name, input_labels, mapped, children, core_count, support=None):
    labels = input_labels[input_labels >= 0]
    _, sizes = np.unique(labels, return_counts=True)
    candidate_tiles = int(np.isfinite(mapped).sum())
    active = mapped >= 0
    row = {
        "experiment": name, "input_points": len(input_labels), "hotspots": len(sizes),
        "core_points": core_count, "border_points": len(labels) - core_count,
        "noise_points": len(input_labels) - len(labels),
        "noise_pct": 100 * (input_labels < 0).mean() if len(input_labels) else np.nan,
        "candidate_original_tiles": candidate_tiles,
        "candidate_original_tiles_retained_pct": 100 * active.sum() / candidate_tiles if candidate_tiles else np.nan,
        "distinct_adaptive_parents_represented": children.loc[active, "adaptive_key"].nunique(),
        "largest_cluster_pct": 100 * sizes.max() / sizes.sum() if len(sizes) else np.nan,
        "cluster_size_min": int(sizes.min()) if len(sizes) else np.nan,
        "cluster_size_median": np.median(sizes) if len(sizes) else np.nan,
        "cluster_size_max": int(sizes.max()) if len(sizes) else np.nan,
        **db.measured_totals(children.loc[active]),
    }
    if support is not None:
        support = np.asarray(support)[active]
        row["clustered_child_median_parent_support"] = np.median(support) if len(support) else np.nan
        row["clustered_child_support_below_five_pct"] = 100 * (support < 5).mean() if len(support) else np.nan
    return row


def compare(name, first, second, area):
    active_first, active_second = first >= 0, second >= 0
    both, either = active_first & active_second, active_first | active_second
    shared = np.isfinite(first) & np.isfinite(second)
    return {
        "comparison": name, "shared_candidate_tiles": int(shared.sum()),
        "jointly_clustered_tiles": int(both.sum()),
        "child_membership_jaccard": both.sum() / either.sum() if either.any() else np.nan,
        "footprint_jaccard": area[both].sum() / area[either].sum() if either.any() else np.nan,
        "ari_noise_as_one_label": adjusted_rand_score(first[shared], second[shared]) if shared.sum() > 1 else np.nan,
        "ari_jointly_clustered": adjusted_rand_score(first[both], second[both]) if both.sum() > 1 else np.nan,
    }


def persistence(baseline, other):
    """Return each baseline cluster's best Jaccard against one comparison cluster."""
    active_first, active_second = baseline >= 0, other >= 0
    first_size = pd.Series(baseline[active_first]).value_counts()
    second_size = pd.Series(other[active_second]).value_counts()
    both = active_first & active_second
    counts = pd.crosstab(baseline[both], other[both])
    if counts.empty:
        return pd.Series(0.0, index=first_size.index)
    sizes = first_size.reindex(counts.index).to_numpy()[:, None] + second_size.reindex(counts.columns).to_numpy()
    return (counts / (sizes - counts.to_numpy())).max(axis=1).reindex(first_size.index, fill_value=0)


def parent_neighbourhoods(measured, reference, adaptive_reference, radii):
    """Compare unique eligible children and parents using the same radii."""
    tree = BallTree(db.coordinates(reference), metric="haversine")
    child_share = reference.network_profile.eq(db.LOWER).mean()
    parent_share = adaptive_reference.network_profile.eq(db.LOWER).mean()
    parent_profiles = adaptive_reference.set_index(db.KEYS).network_profile
    rows = []
    for hotspot, cluster in measured.groupby("hotspot_id"):
        coords = db.coordinates(cluster)
        for radius in radii:
            found = np.unique(np.concatenate(tree.query_radius(coords, r=radius / db.EARTH_RADIUS_KM)))
            local = reference.iloc[found]
            parents = pd.MultiIndex.from_frame(local[["adaptive_key", "quarter"]].drop_duplicates())
            lower_children = int(local.network_profile.eq(db.LOWER).sum())
            lower_parents = int(parent_profiles.loc[parents].eq(db.LOWER).sum())
            lower_child_share, lower_parent_share = lower_children / len(local), lower_parents / len(parents)
            row = {
                "hotspot_id": hotspot,"buffer_km": radius,
                "qualifying_children": len(local), "qualifying_distinct_parents": len(parents),
                "lower_children": lower_children, "lower_distinct_parents": lower_parents,
                "overall_lower_child_share": child_share, "overall_lower_parent_share": parent_share,
                "local_lower_child_share": lower_child_share, "local_lower_parent_share": lower_parent_share,
                "child_concentration_ratio": lower_child_share / child_share,
                "parent_concentration_ratio": lower_parent_share / parent_share,
                "small_sample_flag": len(local) < 20 or len(parents) < 10,
            }
            row["ratio_difference"] = row["child_concentration_ratio"] - row["parent_concentration_ratio"]
            for category in CATEGORIES:
                label = category.lower().replace(" ", "_")
                reliability = local.loc[local.parent_reliability.eq(category)]
                row[f"children_{label}"] = len(reliability)
                row[f"parents_{label}"] = reliability.adaptive_key.nunique()
            rows.append(row)
    return pd.DataFrame(rows)


def hotspot_footprints(measured, national_population):
    """Aggregate disjoint measured polygons and source estimates."""
    rows = []
    for hotspot, points in measured.groupby("hotspot_id"):
        population = points.population.sum(min_count=1)
        area = points.pakistan_area_km2.sum()
        row = {
            "hotspot_id": hotspot, "geometry": shapely.union_all(points.geometry.array),
            **db.measured_totals(points), "tests": int(points.tests.sum()),
            "median_tests_per_child": points.tests.median(),
            "distinct_adaptive_parents": points.adaptive_key.nunique(),
            "core_children": int(points.parent_core.sum()),
            "districts": " | ".join(sorted(points.district_name.dropna().unique())),
            "population_density": population / area,
            "national_population_pct": 100 * population / national_population,
            "population_missing_children": int(points.population.isna().sum()),
            "valid_raster_area_pct": 100 * np.average(
                points.population_valid_area_fraction.fillna(0), weights=points.pakistan_area_km2
            ),
            **{f"child_median_{metric}": points[metric].median() for metric in METRICS},
        }
        rows.append(row)
    footprints = gpd.GeoDataFrame(rows, geometry="geometry", crs=measured.crs)
    projected = footprints.to_crs(AREA_CRS)
    centers = projected.centroid.to_crs(4326)
    footprints["centroid_lat"], footprints["centroid_lon"] = centers.y, centers.x
    footprints["union_area_km2"] = projected.area / 1e6
    return footprints
