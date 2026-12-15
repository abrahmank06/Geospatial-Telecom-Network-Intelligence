"""Adaptive-parent HDBSCAN and footprint diagnostics for Experiment E."""

from dataclasses import dataclass
from time import perf_counter

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from sklearn.metrics import DistanceMetric
from sklearn.neighbors import BallTree

from . import dbscan_hotspots as db
from . import parent_aware_analysis as pa
from .spatial_aggregation import AREA_CRS, METRICS

DENSITY_EDGES = [0, 100, 500, 1500, 5000, np.inf]
DENSITY_LABELS = ["0 to <100", "100 to <500", "500 to <1,500", "1,500 to <5,000", "5,000+"]
MINIMUM_DENSITY_BAND = 500
LONG_EDGE_KM = 3
DISTANCE = DistanceMetric.get_metric("haversine")


@dataclass
class Candidate:
    estimator: object
    labels: np.ndarray
    probabilities: np.ndarray
    runtime: float


def fit_hdbscan(rad, cluster_size, min_samples, method, memory=None, epsilon_km=0):
    """Fit contrib HDBSCAN with an exact BallTree mutual-reachability MST."""
    from hdbscan import HDBSCAN

    kwargs = {"memory": memory} if memory is not None else {}
    t = perf_counter()
    estimator = HDBSCAN(
        min_cluster_size=cluster_size, min_samples=min_samples,
        cluster_selection_method=method, cluster_selection_epsilon=float(epsilon_km / db.EARTH_RADIUS_KM),
        metric="haversine", algorithm="boruvka_balltree", alpha=1.0, allow_single_cluster=False,
        approx_min_span_tree=False, gen_min_span_tree=True, core_dist_n_jobs=1,
        **kwargs,
    ).fit(np.ascontiguousarray(rad))
    return Candidate(estimator, estimator.labels_, estimator.probabilities_, perf_counter() - t)


def density_band(values):
    return pd.cut(values, DENSITY_EDGES, labels=DENSITY_LABELS, right=False).cat.add_categories(
        "Missing"
    ).fillna("Missing")


def project_labels(children, parents, labels):
    parent_keys = pd.MultiIndex.from_frame(children[["adaptive_key", "quarter"]])
    return pd.Series(labels, index=parents.index).reindex(parent_keys).to_numpy(dtype=float)


def direct_distance(first, second):
    """Elementwise geodesic distance in kilometres for paired radian coordinates."""
    delta = (first - second) / 2
    term = np.sin(delta[:, 0]) ** 2 + np.cos(first[:, 0]) * np.cos(second[:, 0]) * np.sin(delta[:, 1]) ** 2
    return 2 * db.EARTH_RADIUS_KM * np.arcsin(np.sqrt(np.clip(term, 0, 1)))


def mst_edges(candidate, rad):
    raw = candidate.estimator.minimum_spanning_tree_.to_numpy()
    ends = raw[:, :2].astype(int)
    return pd.DataFrame({
        "first": ends[:, 0], "second": ends[:, 1],
        "mutual_reachability_km": raw[:, 2] * db.EARTH_RADIUS_KM,
        "geodesic_km": direct_distance(rad[ends[:, 0]], rad[ends[:, 1]]),
    })


def compactness(parents, rad, labels, edges, cache=None):
    """Measure centroid geography independently of measured footprint area."""
    cache = {} if cache is None else cache
    projected = gpd.GeoSeries(gpd.points_from_xy(parents.centroid_lon, parents.centroid_lat),
                              crs=4326).to_crs(AREA_CRS)
    same = (labels[edges["first"]] == labels[edges["second"]]) & (labels[edges["first"]] >= 0)
    internal = edges.loc[same].assign(cluster_label=labels[edges.loc[same, "first"]])
    edges_by_group = dict(tuple(internal.groupby("cluster_label")))
    rows = []
    for group in np.unique(labels[labels >= 0]):
        idx = np.flatnonzero(labels == group)
        key = idx.tobytes()
        if key not in cache:
            points = rad[idx]
            x = np.cos(points[:,0]) * np.cos(points[:,1])
            y = np.cos(points[:,0]) * np.sin(points[:,1])
            z = np.sin(points[:,0])
            midpoint = np.array([[np.arctan2(z.mean(), np.hypot(x.mean(), y.mean())),
                                  np.arctan2(y.mean(), x.mean())]])
            nearest = DISTANCE.pairwise(points, midpoint).argmin()
            center = points[nearest]
            distances = DISTANCE.pairwise(points, center.reshape(1,2))[:,0] * db.EARTH_RADIUS_KM
            diameter = max(DISTANCE.pairwise(points[start:start+256], points).max()
                           for start in range(0,len(points),256)) * db.EARTH_RADIUS_KM
            hull = shapely.convex_hull(shapely.union_all(projected.iloc[idx].array))
            cache[key] = {
                "diameter_km": diameter, "center_lat": np.degrees(center[0]),
                "center_lon": np.degrees(center[1]), "median_center_distance_km": np.median(distances),
                "max_center_distance_km": distances.max(), "centroid_hull_km2": hull.area / 1e6,
            }
        group_edges = edges_by_group.get(group, internal.iloc[:0])
        rows.append({
            "cluster_label": int(group), **cache[key],
            "max_internal_mst_geodesic_km": group_edges.geodesic_km.max(),
            "max_internal_mst_reachability_km": group_edges.mutual_reachability_km.max(),
            "internal_mst_edges_over_3km": int(group_edges.geodesic_km.gt(LONG_EDGE_KM).sum()),
            "internal_mst_edges": len(group_edges),
            "internal_mst_components": len(idx) - len(group_edges),
        })
    return pd.DataFrame(rows)


def cluster_evaluation(parents, children, rad, candidate, configurations, sample, geometry_cache):
    """Evaluate native fit and measured coverage for a single configuration."""
    labels = candidate.labels
    active = labels >= 0
    mapped = project_labels(children, parents, labels)
    footprint = children.loc[mapped >= 0].assign(cluster_label=mapped[mapped >= 0].astype(int))
    edges = mst_edges(candidate, rad)
    geography = compactness(parents, rad, labels, edges, geometry_cache)
    by_cluster = footprint.groupby("cluster_label").agg(
        footprint_area_km2=("pakistan_area_km2","sum"),
        population=("population",lambda x:x.sum(min_count=1)),
        districts_assigned=("district_id","nunique"),
    )
    geography = geography.join(by_cluster, on="cluster_label")
    geography["centroid_hull_to_measured_area"] = geography.centroid_hull_km2 / geography.footprint_area_km2
    groups, sizes = np.unique(labels[active], return_counts=True)
    geography = geography.merge(pd.DataFrame({
        "cluster_label": groups, "parents": sizes,
        "persistence": candidate.estimator.cluster_persistence_,
        "mean_membership_probability": [candidate.probabilities[labels == value].mean() for value in groups],
    }), on="cluster_label", validate="one_to_one")
    rural = parents.population_density.lt(MINIMUM_DENSITY_BAND)
    rural_children = children.population_density.lt(MINIMUM_DENSITY_BAND) & np.isfinite(mapped)
    parent_persistence = candidate.estimator.cluster_persistence_
    row = {
        **configurations,
        "hotspots": len(groups), "clustered_parents": int(active.sum()),
        "clustered_parent_pct": 100 * active.mean(), "noise_parents": int((~active).sum()),
        "noise_pct": 100 * (~active).mean(), "min_cluster_size_observed": sizes.min(),
        "median_cluster_size": np.median(sizes), "mean_cluster_size": sizes.mean(),
        "max_cluster_size": sizes.max(), "largest_cluster_pct": 100 * sizes.max()/active.sum(),
        "median_persistence": np.median(parent_persistence),
        "mean_persistence": parent_persistence.mean(), "min_persistence": parent_persistence.min(),
        "max_persistence": parent_persistence.max(),
        "mean_membership_probability": candidate.probabilities[active].mean(),
        "median_membership_probability": np.median(candidate.probabilities[active]),
        "p10_membership_probability": np.quantile(candidate.probabilities[active], .1),
        "relative_validity": candidate.estimator.relative_validity_,
        "fit_seconds": candidate.runtime, **pa.dbcv_sample(rad, labels, sample),
        **db.measured_totals(footprint),
        "eligible_lower_area_pct": 100 * footprint.pakistan_area_km2.sum() / children.loc[np.isfinite(mapped),"pakistan_area_km2"].sum(),
        "eligible_lower_population_pct": 100 * footprint.population.sum() / children.loc[np.isfinite(mapped),"population"].sum(),
        "districts_represented": footprint.district_id.nunique(),
        "low_density_parent_retention_pct": 100 * active[rural].mean(),
        "low_density_child_retention_pct": 100 * (mapped[rural_children] >= 0).mean(),
        "median_diameter_km": geography.diameter_km.median(),
        "p90_diameter_km": geography.diameter_km.quantile(.9),
        "max_diameter_km": geography.diameter_km.max(),
        "clusters_with_long_edges": int(geography.internal_mst_edges_over_3km.gt(0).sum()),
        "max_internal_edge_km": geography.max_internal_mst_geodesic_km.max(),
    }
    return row, geography.assign(**configurations), mapped


def retention(children, parents, mapped, name):
    """Compare actual eligible denominators by density, zoom and administration."""
    eligible = np.isfinite(mapped)
    subset = children.loc[eligible].copy()
    subset["clustered"] = mapped[eligible] >= 0
    subset["density_band"] = density_band(subset.population_density)
    subset["parent_density_band"] = density_band(subset.parent_density)
    covered = subset.groupby(["adaptive_key","quarter"]).clustered.any().reindex(parents.index,fill_value=False)
    parent = parents.assign(parent_clustered=covered, parent_density_band=density_band(parents.population_density))
    rows = []
    for field in ("density_band","parent_density_band","adaptive_zoom","district_name","region","measurement_density_band"):
        for value, group in subset.groupby(field,observed=True,dropna=False):
            clustered = group.loc[group.clustered]
            # Districts/regions can contain portions of the same parent.
            if field == "parent_density_band":
                parent_subset = parent.loc[parent.parent_density_band.eq(value)]
                all_parents, retained_parents = len(parent_subset), int(parent_subset.parent_clustered.sum())
            else:
                all_parents, retained_parents = group.adaptive_key.nunique(), clustered.adaptive_key.nunique()
            rows.append({
                "experiment":name,"stratum_type":field,"stratum":str(value),
                "eligible_parents":all_parents,"clustered_parents":retained_parents,
                "parent_retention_pct":100*retained_parents/all_parents if all_parents else np.nan,
                "eligible_children":len(group),"clustered_children":len(clustered),
                "child_retention_pct":100*len(clustered)/len(group),
                "area_km2":clustered.pakistan_area_km2.sum(),
                "population":clustered.population.sum(min_count=1),
            })
    return pd.DataFrame(rows)


def bounded_tree_sensitivity(candidate, rad, cap_km, minimum):
    """Post-fit sensitivity only: cut long geodesic edges on the fitted MST."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    base = candidate.labels
    edges = mst_edges(candidate,rad)
    left,right = edges["first"].to_numpy(),edges["second"].to_numpy()
    valid = (base[left] >= 0) & (base[left] == base[right]) & edges.geodesic_km.le(cap_km).to_numpy()
    graph = coo_matrix((np.ones(valid.sum()),(left[valid],right[valid])),shape=(len(base),len(base)))
    _, components = connected_components(graph,directed=False)
    labels = np.full(len(base),-1,dtype=int)
    active = base >= 0
    ids, sizes = np.unique(components[active],return_counts=True)
    for number, value in enumerate(ids[sizes >= minimum]):
        labels[components == value] = number
    return labels

def join_experiments(fixed, adaptive, children):
    """Reuse the persisted A, C and D labels and reproduce the saved B run."""
    fixed_output = gpd.read_parquet(db.OUTPUT / "dbscan_clustered_units.parquet").set_index(db.KEYS)
    prior = db.OUTPUT / "resolution_experiments"
    final_d = db.OUTPUT / "parent_aware"
    c = pd.read_parquet(prior / "experiment_c_measured_tiles.parquet", columns=db.CHILD_KEYS+["dbscan_label"])
    d = pd.read_parquet(final_d / "parent_aware_clustered_units.parquet",
                        columns=db.CHILD_KEYS+["parent_aware_label"])
    keys = pd.MultiIndex.from_frame(children[db.CHILD_KEYS])
    a_units = fixed.loc[fixed.network_profile.eq(db.LOWER)]
    b_units = adaptive.loc[adaptive.network_profile.eq(db.LOWER)]
    a = fixed_output.loc[a_units.index,"dbscan_label"].to_numpy(dtype=int)
    b, _ = db.fit_candidate(db.coordinates(b_units),3,5)
    results = {
        "A":db.child_labels(children,a_units,a,"fixed_key"),
        "B":db.child_labels(children,b_units,b,"adaptive_key"),
        "C": c.set_index(db.CHILD_KEYS).dbscan_label.reindex(keys).to_numpy(dtype=float,na_value=np.nan),
        "D": d.set_index(db.CHILD_KEYS).parent_aware_label.reindex(keys).to_numpy(dtype=float,na_value=np.nan),
    }
    original = pd.read_csv(final_d/"parent_aware_abcd_comparison.csv").set_index("experiment")
    for name, values in results.items():
        assert np.isfinite(values).sum() == original.loc[name,"candidate_original_tiles"]
        assert (values >= 0).sum() == original.loc[name,"original_measured_tiles"]
        assert np.isclose(children.loc[values >= 0,"pakistan_area_km2"].sum(),original.loc[name,"measured_area_km2"])
    return results, original


def enrich_children(children, reference, districts):
    fields = reference[["network_profile","observation_reliability","zoom_level","population_density"]].rename(
        columns={"observation_reliability":"parent_reliability","zoom_level":"adaptive_zoom",
                 "population_density":"parent_density"}
    )
    rad = db.coordinates(reference)
    near = BallTree(rad,metric="haversine").query_radius(rad,r=3/db.EARTH_RADIUS_KM,count_only=True)-1
    fields = fields.assign(eligible_parents_within_3km=near)
    children = children.join(fields,on=["adaptive_key","quarter"],validate="many_to_one")
    children["region"] = children.district_id.map(districts.set_index("shapeID").ADM1_NAME)
    children["measurement_density_band"] = pd.cut(
        children.eligible_parents_within_3km,[-1,5,15,30,np.inf],
        labels=["0–5","6–15","16–30","31+"],
    )
    return children


def agreement_breakdown(children, parents, mapped_d, mapped_e):
    eligible = np.isfinite(mapped_e)
    subset = children.loc[eligible].copy()
    d, e = mapped_d[eligible]>=0, mapped_e[eligible]>=0
    subset["agreement"] = np.select([d & e,d & ~e,~d & e],["Both","D only","E only"],default="Noise in both")
    subset["density_band"] = density_band(subset.population_density)
    rows, strata = [], []
    for name, group in subset.groupby("agreement"):
        keys = pd.MultiIndex.from_frame(group[["adaptive_key","quarter"]].drop_duplicates())
        unique_parents = parents.loc[keys]
        rows.append({
            "agreement":name,**db.measured_totals(group),
            "distinct_adaptive_parents":len(keys),
            "median_child_download_mbps":group.avg_d_mbps.median(),
            "median_child_upload_mbps":group.avg_u_mbps.median(),
            "median_child_latency_ms":group.avg_lat_ms.median(),
            "median_tests_per_distinct_adaptive_parent":unique_parents.tests.median(),
        })
        for type_ in ("district_name","density_band","adaptive_zoom"):
            for value, subgroup in group.groupby(type_,observed=True,dropna=False):
                strata.append({"agreement":name,"stratum_type":type_,"stratum":str(value),
                               **db.measured_totals(subgroup)})
    return subset, pd.DataFrame(rows), pd.DataFrame(strata)


def footprint_outputs(children, parents, mapped, fitted, cluster_metrics, districts, national_population):
    measured = children.loc[mapped>=0].copy()
    measured["hotspot_id"] = [f"E-{int(label)+1:03d}" for label in mapped[mapped>=0]]
    # The shared footprint utility counts optional core flags; HDBSCAN uses
    # membership probabilities instead, so remove that helper's core column.
    measured["parent_core"] = False
    footprints = pa.hotspot_footprints(measured,national_population).drop(columns="core_children")
    native = cluster_metrics.drop(columns=["population","footprint_area_km2","districts_intersected_count"], errors="ignore").copy()
    native["hotspot_id"] = native.cluster_label.map(lambda label:f"E-{label+1:03d}")
    footprints = footprints.merge(native,on="hotspot_id",validate="one_to_one")
    active = parents.assign(cluster_label=fitted.labels)
    groups=active.loc[active.cluster_label.ge(0)].groupby("cluster_label")
    for metric in METRICS:
        footprints[f"parent_median_{metric}"] = footprints.cluster_label.map(groups[metric].median())
    district_equal = districts.to_crs(AREA_CRS)
    shapes=footprints.to_crs(AREA_CRS)
    left,right=district_equal.sindex.query(shapes.geometry,predicate="intersects")
    hit=shapely.area(shapely.intersection(shapes.geometry.array[left],district_equal.geometry.array[right]))>0
    link=pd.DataFrame({"hotspot_id":shapes.hotspot_id.to_numpy()[left[hit]],
                       "district":districts.shapeName.to_numpy()[right[hit]]})
    intersected=link.groupby("hotspot_id").district.agg(
        districts_intersected=lambda x:" | ".join(sorted(set(x))), districts_intersected_count="nunique"
    )
    return measured,footprints.join(intersected,on="hotspot_id",validate="one_to_one")

def child_district_links(children, districts, candidate_mask):
    """Index district interiors touched by measured candidate-child footprints."""
    positions = np.flatnonzero(candidate_mask)
    geometry = children.geometry.array[positions]
    left, right = districts.sindex.query(geometry, predicate="intersects")
    intersects_in_area = shapely.relate_pattern(
        geometry[left], districts.geometry.array[right], "2********"
    )
    return positions[left[intersects_in_area]], right[intersects_in_area]
