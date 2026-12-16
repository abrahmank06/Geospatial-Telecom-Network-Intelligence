"""Exploratory investigation evidence on separate parent and D-hotspot grains."""

from hashlib import file_digest

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from . import isolation_anomalies as anomaly
from .dbscan_hotspots import CHILD_KEYS, DATA, KEYS, OUTPUT as HOTSPOTS, PROCESSED, ROOT

OUTPUT = PROCESSED / "investigation_exploration"
METRICS = ["avg_d_mbps", "avg_u_mbps", "avg_lat_ms"]
PERCENTILES = ["download_adverse_percentile", "upload_adverse_percentile", "latency_adverse_percentile"]
DIRECTION = np.array([-1, -1, 1])
RELIABILITY = ["Low", "Moderate", "Higher"]


def protected_hashes():
    files = []
    for directory in [HOTSPOTS, anomaly.OUTPUT, PROCESSED / "isolation_forest_audit",
                      PROCESSED / "adaptive_sampling", PROCESSED / "zoom15_eda"]:
        files.extend(path for path in directory.rglob("*") if path.is_file())
    files += [PROCESSED / "pakistan_telecom.parquet", DATA / "ookla_pakistan.parquet"]
    result = {}
    for path in sorted(set(files)):
        with path.open("rb") as stream:
            result[str(path.relative_to(ROOT))] = file_digest(stream, "sha256").hexdigest()
    return result


def adverse_percentiles(values, reference):
    """Use the empirical midpoint rank in one fixed parent reference."""
    values = np.asarray(values, dtype=float) * DIRECTION
    reference = np.asarray(reference, dtype=float) * DIRECTION
    rankings = []
    for value, baseline in zip(values.T, reference.T):
        ordered = np.sort(baseline[np.isfinite(baseline)])
        lo = np.searchsorted(ordered, value, side="left")
        hi = np.searchsorted(ordered, value, side="right")
        rankings.append(np.where(np.isfinite(value), 50 * (lo + hi) / len(ordered), np.nan))
    return np.column_stack(rankings)


def load_evidence():
    base = PROCESSED / "isolation_forest_audit"
    parents = gpd.read_parquet(base / "final_adaptive_parent_anomalies.parquet")
    children = gpd.read_parquet(base / "final_measured_child_anomalies.parquet").set_geometry("pakistan_geometry")
    hotspots = gpd.read_parquet(HOTSPOTS / "parent_aware/parent_aware_hotspot_footprints.parquet")
    source_summary = pd.read_csv(base / "hotspot_statistics_replayed.csv")
    assert not parents.duplicated(KEYS).any() and not children.duplicated(CHILD_KEYS).any()
    assert all(frame.crs.to_epsg() == 4326 for frame in [parents, children, hotspots])
    parents = parents.loc[parents.meets_modelling_threshold].copy()
    assert len(parents) == 14662 and parents.observation_reliability.isin(RELIABILITY).all()
    assert parents.adverse_anomaly.sum() == 291
    assert (parents.adverse_anomaly & parents.outside_both_hotspot_footprints).sum() == 86
    parents[PERCENTILES] = adverse_percentiles(parents[METRICS], parents[METRICS])
    parents["severity_mean"] = parents[PERCENTILES].mean(axis=1)
    parents["severity_max"] = parents[PERCENTILES].max(axis=1)
    parents["severity_masking_gap"] = parents.severity_max - parents.severity_mean
    parents["sampling_neighbourhood"] = np.where(parents.eligible_neighbours_3km.le(5), "Sparse (0–5)", "Denser (6+)")
    parents["spatial_membership"] = np.select(
        [parents.d_member_child_fraction.gt(0) & parents.e_member_child_fraction.gt(0),
         parents.d_member_child_fraction.gt(0), parents.e_member_child_fraction.gt(0)],
        ["D and E", "D only", "E only"], default="Neither",
    )
    parents["adverse_status"] = np.where(parents.adverse_anomaly, "IF-A adverse", "Other")
    parents["ifc_contextual_adverse"] = parents.ifc_direction.eq("Adverse").where(
        parents.ifc_percentile.notna()
    ).astype("boolean") & parents.ifc_top_5_flag
    children = children.loc[children.network_profile.notna()].copy()
    child_groups = children.groupby(["adaptive_key","quarter"],sort=False)
    groups = child_groups.agg(
        child_count=("source_quadkey","size"), area=("pakistan_area_km2","sum"),
        known_population=("population",lambda v:v.sum(min_count=1)),
    )
    linked = groups.reindex(pd.MultiIndex.from_frame(parents[KEYS]))
    for actual,expected in [("child_count","measured_child_tiles"),("area","pakistan_area_km2"),
                            ("known_population","population")]:
        np.testing.assert_allclose(linked[actual],parents[expected],equal_nan=True)
    assert len(children) == 39044
    footprints = child_groups.pakistan_geometry.agg(lambda v:shapely.union_all(v.array))
    parents = parents.set_geometry(gpd.GeoSeries(
        footprints.reindex(pd.MultiIndex.from_frame(parents[KEYS])).array,
        index=parents.index,crs=children.crs,
    ).rename("geometry"))
    primary = source_summary.loc[source_summary.method.eq("D primary")].drop(columns="method")
    fields = ["hotspot_id","median_parent_avg_d_mbps","median_parent_avg_u_mbps","median_parent_avg_lat_ms",
              "distinct_parents","adverse_parents","adverse_pct","median_anomaly_percentile","max_anomaly_percentile",
              "small_parent_denominator"]
    hotspots = hotspots.merge(primary[fields],on="hotspot_id",validate="one_to_one")
    assert len(hotspots) == len(primary) == 213
    d_children = children.loc[children.d_hotspot_id.notna()].copy()
    d_groups = d_children.groupby("d_hotspot_id")
    np.testing.assert_allclose(hotspots.set_index("hotspot_id").loc[d_groups.size().index,"original_measured_tiles"],
                               d_groups.size())
    overlap = d_children.loc[d_children.e_member].groupby("d_hotspot_id").agg(
        hdbscan_overlap_children=("source_quadkey","size"),hdbscan_overlap_area_km2=("pakistan_area_km2","sum"),
        hdbscan_overlap_known_population=("population",lambda values:values.sum(min_count=1)),
    )
    hotspots = hotspots.join(overlap,on="hotspot_id",validate="one_to_one")
    additive = ["hdbscan_overlap_children","hdbscan_overlap_area_km2"]
    hotspots[additive] = hotspots[additive].fillna(0)
    hotspots.loc[hotspots.hdbscan_overlap_children.eq(0),"hdbscan_overlap_known_population"] = 0
    hotspots["hdbscan_overlap_area_pct"] = 100 * hotspots.hdbscan_overlap_area_km2 / hotspots.measured_area_km2
    membership = d_children[["d_hotspot_id","adaptive_key","quarter"]].drop_duplicates()
    parent_fields = KEYS+["observation_reliability","ifc_contextual_adverse","ifc_percentile","severity_mean","severity_max"]
    members = membership.merge(parents[parent_fields].rename(columns={"quadkey":"adaptive_key"}),
                               on=["adaptive_key","quarter"],validate="many_to_one")
    strata = pd.crosstab(members.d_hotspot_id,members.observation_reliability).reindex(columns=RELIABILITY,fill_value=0)
    strata = strata.rename(columns=lambda name:"distinct_parents_"+name.lower())
    context = members.groupby("d_hotspot_id").agg(
        median_parent_severity_mean=("severity_mean","median"),
        median_parent_severity_max=("severity_max","median"),
        ifc_contextual_adverse_parents=("ifc_contextual_adverse","sum"),
        ifc_scored_parents=("ifc_percentile","count"),
        median_ifc_percentile=("ifc_percentile","median"),
    )
    hotspots = hotspots.join(strata,on="hotspot_id",validate="one_to_one").join(context,on="hotspot_id",validate="one_to_one")
    np.testing.assert_array_equal(hotspots[strata.columns].sum(axis=1),hotspots.distinct_parents)
    hotspot_metrics = ["median_parent_"+col for col in METRICS]
    hotspots[PERCENTILES] = adverse_percentiles(hotspots[hotspot_metrics],parents[METRICS])
    hotspots["severity_mean"] = hotspots[PERCENTILES].mean(axis=1)
    hotspots["severity_max"] = hotspots[PERCENTILES].max(axis=1)
    hotspots["severity_masking_gap"] = hotspots.severity_max-hotspots.severity_mean
    hotspots["denominator_status"] = np.where(hotspots.small_parent_denominator,"Fewer than 20 parents","20+ parents")
    np.testing.assert_allclose(hotspots.measured_area_km2.sum(),d_children.pakistan_area_km2.sum())
    np.testing.assert_allclose(hotspots.population.sum(),d_children.population.sum())
    assert parents.geometry.is_valid.all() and hotspots.geometry.is_valid.all()
    return parents, hotspots


def distribution_tables(data, columns, grain):
    base = data[columns]
    desc = base.describe(percentiles=[.01,.1,.25,.5,.75,.9,.95,.99]).T
    desc["missing"] = base.isna().sum()
    desc["zeros"] = base.eq(0).sum()
    desc["skew"] = base.skew()
    return desc.rename_axis("metric").reset_index().assign(grain=grain), base.corr(method="spearman")


def gap_diagnostics(data,columns):
    """Locate central observed spacings without treating them as breakpoints."""
    rows=[]
    for column in columns:
        values=data[column].dropna().sort_values().to_numpy()
        if column=="population":
            values=np.log1p(values)
        low,high=np.quantile(values,[.1,.9])
        positions=np.flatnonzero((values[:-1]>=low)&(values[1:]<=high))
        if not len(positions) or high==low:
            continue
        gaps=np.diff(values)
        index=positions[np.argmax(gaps[positions])]
        midpoint=(values[index]+values[index+1])/2
        rows.append({"axis":column,"gap_boundary":np.expm1(midpoint) if column=="population" else midpoint,
                     "largest_central_gap":gaps[index],"central_p10_p90_span":high-low,
                     "gap_pct_of_central_span":100*gaps[index]/(high-low),
                     "left_n":index+1,"right_n":len(values)-index-1,
                     "scale":"log1p" if column=="population" else "native"})
    return pd.DataFrame(rows)


def coverage_summary(group,metrics,area,grain):
    result={"observations":len(group),"measured_area_km2":group[area].sum(),
            "known_population_units":int(group.population.notna().sum()),
            "unknown_population_units":int(group.population.isna().sum()),
            "estimated_residents_known":group.population.sum(min_count=1)}
    result.update({f"median_{col.removeprefix('median_parent_')}":group[col].median() for col in metrics})
    for category in RELIABILITY:
        count=(group.observation_reliability.eq(category).sum() if grain=="Parents" else
               group["distinct_parents_"+category.lower()].sum())
        result["reliability_"+category.lower()] = int(count)
    return result


def _bands(values,cuts,labels):
    limits=np.unique(cuts)
    bands=pd.cut(values,[-np.inf,*limits,np.inf],labels=labels if len(limits)==len(labels)-1 else None)
    return bands.astype("string").fillna("Unknown")


def category_summaries(data,grain,gaps):
    axes=["population","adverse_anomaly"] if grain=="Parents" else ["population","adverse_pct","parent_concentration_ratio"]
    metrics=METRICS if grain=="Parents" else ["median_parent_"+name for name in METRICS]
    area="pakistan_area_km2" if grain=="Parents" else "measured_area_km2"
    lookup=gaps.set_index("axis").gap_boundary.to_dict()
    rows,cut_rows=[],[]
    for severity in ("severity_mean","severity_max"):
        for axis in axes:
            for scheme,quantiles in [("Median",[.5]),("Quartile tails",[.25,.75]),("Largest central spacing",None)]:
                if quantiles is None and (severity not in lookup or axis not in lookup):
                    continue
                sev=[lookup[severity]] if quantiles is None else data[severity].quantile(quantiles).tolist()
                labels=["At or below","Above"] if len(sev)==1 else ["Bottom quartile","Middle half","Top quartile"]
                x=_bands(data[severity],sev,labels)
                if axis=="adverse_anomaly":
                    group=data[axis].map({True:"IF-A adverse",False:"Other"})
                    cuts=[]
                else:
                    cuts=[lookup[axis]] if quantiles is None else data[axis].quantile(quantiles).tolist()
                    group=_bands(data[axis],cuts,labels)
                cut_rows.extend({"grain":grain,"severity":severity,"second_axis":axis,"scheme":scheme,
                                 "axis":name,"cut_index":i+1,"cut_value":value}
                                for name,values in [(severity,sev),(axis,cuts)] for i,value in enumerate(values))
                for (label,bin_name), subset in data.assign(first_band=x,second_band=group).groupby(
                    ["first_band","second_band"],observed=True,dropna=False
                ):
                    rows.append({"grain":grain,"severity":severity,"second_axis":axis,"scheme":scheme,
                                 "severity_band":label,"second_band":bin_name,
                                 **coverage_summary(subset,metrics,area,grain)})
    return pd.DataFrame(rows),pd.DataFrame(cut_rows)


def nondominated(values):
    """Exact maximization frontier, retaining all ties and excluding missing objectives."""
    values=np.asarray(values,dtype=float)
    finite=np.isfinite(values).all(axis=1)
    mask=np.zeros(len(values),dtype=bool)
    unique,inverse=np.unique(values[finite],axis=0,return_inverse=True)
    # Lexicographic descending order ensures a later vector cannot dominate
    # an earlier vector. Distinct preceding vectors require strict improvement
    # in at least one coordinate when all are comparable.
    order=np.lexsort(tuple(-unique[:,i] for i in reversed(range(unique.shape[1]))))
    open_front=np.empty_like(unique)
    kept=np.zeros(len(unique),dtype=bool)
    size=0
    for index in order:
        point=unique[index]
        if size and np.any(np.all(open_front[:size]>=point,axis=1)):
            continue
        open_front[size]=point
        kept[index]=True
        size+=1
    mask[finite]=kept[inverse]
    return mask


def pareto_tables(data,grain):
    fields=METRICS if grain=="Parents" else ["median_parent_"+name for name in METRICS]
    keys=KEYS if grain=="Parents" else ["hotspot_id"]
    area="pakistan_area_km2" if grain=="Parents" else "measured_area_km2"
    pop=data.population.to_numpy()
    physical=data[fields].to_numpy(dtype=float)*DIRECTION
    comparisons={
        "Raw performance plus resident exposure":np.column_stack([pop,physical]),
        "Mean adverse rank plus resident exposure":np.column_stack([pop,data.severity_mean]),
        "Max adverse rank plus resident exposure":np.column_stack([pop,data.severity_max]),
    }
    if grain=="Hotspots":
        comparisons["Raw performance, exposure and concentration"]=np.column_stack(
            [pop,physical,data.parent_concentration_ratio]
        )
    rows,tables=[],[]
    for name,values in comparisons.items():
        included=np.isfinite(values).all(axis=1)
        kept=nondominated(values)
        result=data.loc[kept]
        rows.append({"grain":grain,"objectives":name,"objective_count":values.shape[1],
                     "comparable":int(included.sum()),"excluded_incomplete":int((~included).sum()),
                     "frontier":int(kept.sum()),"frontier_pct":100*kept.sum()/included.sum(),
                     **coverage_summary(result,fields,area,grain)})
        extra=["observation_reliability","network_profile","adverse_anomaly"] if grain=="Parents" else [
            "distinct_parents","adverse_pct","parent_concentration_ratio"]
        columns=keys+fields+["population",area,"severity_mean","severity_max",*extra]
        tables.append(result[columns].assign(grain=grain,objectives=name))
    return pd.DataFrame(rows),pd.concat(tables,ignore_index=True)
