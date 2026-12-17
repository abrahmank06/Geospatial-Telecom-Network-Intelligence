"""Relative investigation criteria for the finalized 2025Q1 evidence."""
from hashlib import file_digest
from itertools import combinations
import json

import geopandas as gpd
import numpy as np
import pandas as pd

from .investigation_exploration import (
    OUTPUT as SOURCE, PROCESSED, DATA, METRICS, PERCENTILES, adverse_percentiles,
)

OUT = PROCESSED / "investigation_tags_v1"
AUDIT = PROCESSED / "isolation_forest_audit"
NAMES = {
    "multi_metric": "Multi-metric underperformance",
    "single_extreme": "Single-metric extreme",
    "high_exposure": "High population exposure",
    "concentrated": "Spatially concentrated underperformance",
    "isolated": "Isolated adverse anomaly",
    "adverse_concentration": "Adverse anomaly concentration",
    "verify": "Measurement verification required",
}
BASE = dict(multi=75, extreme=95, exposure=75, ratio=1., low_share=.5)
GRID = dict(multi=[70,75,80], extreme=[90,95,97.5], exposure=[70,75,90],
            ratio=[1.,1.25,1.5], low_share=[.4,.5,.6])
RANKS = ["tag_" + key for key in PERCENTILES]
LEVELS = ["low","moderate","higher"]
FRONTS = {"raw":"Raw performance plus resident exposure",
          "mean":"Mean adverse rank plus resident exposure",
          "max":"Max adverse rank plus resident exposure",
          "concentration":"Raw performance, exposure and concentration"}
LOWER = "Lower Network Performance"


def snapshot():
    result = {}
    for path in PROCESSED.parent.rglob("*"):
        if path.is_file() and OUT not in path.parents and path.suffix.lower() not in {".tif",".zip"}:
            with path.open("rb") as stream:
                result[str(path.relative_to(PROCESSED.parent))] = file_digest(stream,"sha256").hexdigest()
    return result


def select(frame, tags, mode):
    flags = frame[["tag_"+t for t in tags]].fillna(False)
    if mode == "AND":
        return flags.all(axis=1)
    if mode == "OR":
        return flags.any(axis=1)
    raise ValueError(mode)


def read_inputs():
    parents = gpd.read_parquet(SOURCE/"individual_location_analysis.parquet").reset_index(drop=True)
    hotspots = gpd.read_parquet(SOURCE/"primary_hotspot_analysis.parquet").reset_index(drop=True)
    children = pd.read_parquet(AUDIT/"final_measured_child_anomalies.parquet",
        columns=["adaptive_key","source_quadkey","quarter","population","pakistan_area_km2","d_hotspot_id"])
    assert children.quarter.unique().tolist() == parents.quarter.unique().tolist() == ["2025Q1"]
    children = children[children.adaptive_key.isin(parents.quadkey)].copy()
    links = children.groupby(["adaptive_key","d_hotspot_id"]).size().rename("children").reset_index()
    links["fraction"] = links.children / links.adaptive_key.map(parents.set_index("quadkey").measured_child_tiles)
    links["ratio"] = links.d_hotspot_id.map(hotspots.set_index("hotspot_id").parent_concentration_ratio)
    assert links.ratio.notna().all()
    np.testing.assert_allclose(links.groupby("adaptive_key").fraction.sum().reindex(parents.quadkey,fill_value=0),
                               parents.d_member_child_fraction)
    parents["maximum_d_ratio"] = parents.quadkey.map(links.groupby("adaptive_key").ratio.max())
    details = {}
    for row in links[links.ratio > BASE["ratio"]].itertuples():
        details.setdefault(row.adaptive_key, []).append(dict(hotspot=row.d_hotspot_id,
            children=row.children, fraction=row.fraction, concentration=row.ratio))
    parents["qualifying_hotspots_json"] = [json.dumps(details.get(k,[])) for k in parents.quadkey]
    hotspots["low_share"] = hotspots.distinct_parents_low / hotspots.distinct_parents
    hotspots["support_warning_lt10"] = hotspots.distinct_parents.lt(10)
    return parents, hotspots, children


def rules(df, hot, multi=75, extreme=95, exposure=75, ratio=1., low_share=.5):
    ranks = df[RANKS]
    multiple = ranks.ge(multi).sum(axis=1).ge(2)
    extremes = ranks.ge(extreme).sum(axis=1)
    exposed = df.population.astype("Float64").ge(df.population.quantile(exposure/100))
    flags = dict(multi_metric=multiple, single_extreme=extremes.eq(1))
    if hot:
        cutoff = df.loc[df.adverse_pct.gt(0),"adverse_pct"].quantile(.75)
        flags.update(high_exposure=exposed, concentrated=df.parent_concentration_ratio.gt(ratio),
                     adverse_concentration=df.adverse_pct.ge(cutoff), verify=df.low_share.gt(low_share))
    else:
        lower = df.network_profile.eq(LOWER)
        flags.update(high_exposure=(exposed & lower).mask(df.population.isna()),
                     concentrated=df.maximum_d_ratio.gt(ratio),
                     isolated=df.adverse_anomaly & df.d_member_child_fraction.eq(0) & df.e_member_child_fraction.eq(0),
                     verify=df.observation_reliability.eq("Low") & (multiple | extremes.gt(0) | df.adverse_anomaly | lower))
    return pd.DataFrame(flags), extremes.gt(0)


def annotate(df, hot, fronts):
    key = "hotspot_id" if hot else "quadkey"
    metrics = ["median_parent_"+m for m in METRICS] if hot else METRICS
    ranks = adverse_percentiles(df[metrics],df[metrics])
    assert np.isfinite(ranks).all()
    if not hot:
        np.testing.assert_array_equal(ranks,df[PERCENTILES])
        ranks = df[PERCENTILES].values
    df[RANKS] = ranks
    flags, df["any_extreme"] = rules(df, hot, **BASE)
    df["unknown_population"] = df.population.isna()
    df["population_cutoff"] = df.population.quantile(.75)
    df["multi_cutoff"] = BASE["multi"]
    df["extreme_cutoff"] = BASE["extreme"]
    df["concentration_cutoff"] = BASE["ratio"]
    if hot:
        df["adverse_pct_cutoff"] = df.loc[df.adverse_pct.gt(0),"adverse_pct"].quantile(.75)
        df["low_share_cutoff"] = BASE["low_share"]
    for tag in flags:
        df["tag_"+tag] = flags[tag]
    for label, objective in FRONTS.items():
        if label == "concentration" and not hot:
            continue
        ids = fronts.loc[fronts.objectives.eq(objective),key].dropna()
        assert len(ids) and ids.isin(df[key]).all()
        df["pareto_"+label] = df[key].isin(ids).astype("boolean").mask(df.unknown_population)
    df["tag_count"] = flags.sum(axis=1).astype(int)
    for label, cutoff in [("qualifying",75),("extreme",95)]:
        mask = ranks >= cutoff
        df[label+"_metric_count"] = mask.sum(axis=1)
        df[label+"_metrics"] = [", ".join(np.array(["download","upload","latency"])[m]) for m in mask]
    combinations_list, explanations = [], []
    for row, active in zip(df.itertuples(),flags.fillna(False).to_dict("records")):
        explanations_row = {}
        if active["multi_metric"]:
            explanations_row["multi_metric"] = "Adverse percentile >= 75 for "+row.qualifying_metrics
        if active["single_extreme"]:
            explanations_row["single_extreme"] = "Only "+row.extreme_metrics+" has adverse percentile >= 95"
        if active["high_exposure"]:
            explanations_row["high_exposure"] = ("" if hot else LOWER+", ")+f"{row.population} >= {row.population_cutoff} residents"
        if active["concentrated"]:
            explanations_row["concentrated"] = (f"Ratio {row.parent_concentration_ratio} > 1" if hot
                else "D ratios > 1 with measured child fractions "+row.qualifying_hotspots_json)
        if hot:
            if active["adverse_concentration"]:
                explanations_row["adverse_concentration"] = f"{row.adverse_parents}/{row.distinct_parents} parents, {row.adverse_pct}% >= {row.adverse_pct_cutoff}%"
            if active["verify"]:
                explanations_row["verify"] = f"{row.distinct_parents_low}/{row.distinct_parents} Low > 50%"
        else:
            if active["isolated"]:
                explanations_row["isolated"] = "IF-A adverse and D and E child fractions both zero"
            if active["verify"]:
                reasons = [name for name,ok in [("multi-metric",row.tag_multi_metric),
                    ("extreme "+row.extreme_metrics,row.any_extreme),("IF-A adverse",row.adverse_anomaly),
                    (LOWER,row.network_profile == LOWER)] if ok]
                explanations_row["verify"] = "Low reliability with "+", ".join(reasons)
        assert set(explanations_row) == {k for k,v in active.items() if v}
        combinations_list.append(" | ".join(NAMES[t] for t in explanations_row))
        explanations.append(json.dumps(explanations_row))
    df["tag_names"] = combinations_list
    df["tag_triggers_json"] = explanations
    return flags


def similarity(a,b):
    return (a & b).sum() / (a | b).sum() if (a | b).any() else 1.


def summaries(df, flags, children, hot):
    grain = "hotspots" if hot else "parents"
    key, child_key = ("hotspot_id","d_hotspot_id") if hot else ("quadkey","adaptive_key")
    membership = children[child_key].isin(df[key])
    child = children[membership]
    flags = flags.fillna(False).astype(bool)
    area = "measured_area_km2" if hot else "pakistan_area_km2"
    def stats(mask):
        units = df[mask.fillna(False)]
        # Child IDs are unique in this quarter. Use a set union for every selection.
        subset = child[child[child_key].isin(units[key])]
        np.testing.assert_allclose(subset.pakistan_area_km2.sum(),units[area].sum())
        np.testing.assert_allclose(subset.population.sum(),units.population.sum())
        levels = (df.loc[mask.fillna(False),["distinct_parents_"+l for l in LEVELS]].sum().to_numpy()
                  if hot else units.observation_reliability.str.lower().value_counts().reindex(LEVELS,fill_value=0).values)
        return dict(units=len(units),pct=100*len(units)/len(df),children=len(subset),
                    area_km2=subset.pakistan_area_km2.sum(),known_residents=subset.population.sum(min_count=1),
                    unknown_units=units.population.isna().sum(),**dict(zip(LEVELS,levels)))
    def save(name,rows):
        pd.DataFrame(rows).to_csv(OUT/f"{grain}_{name}.csv",index=False)
    frequency = pd.DataFrame([dict(tag=t,name=NAMES[t],**stats(flags[t])) for t in flags])
    save("frequency",frequency)
    save("unions",[dict(group=name,**stats(mask)) for name,mask in
         [("any",flags.any(axis=1)),("none",~flags.any(axis=1)),("all units",df[key].notna())]])
    for field in ["tag_count","tag_names"]:
        counts = df[field].replace("","No tags").value_counts().rename_axis(field).reset_index(name="units")
        counts["pct"] = 100*counts.units/len(df)
        save(field,counts)
    intersections = flags.astype(int).T @ flags.astype(int)
    jaccard = intersections.copy().astype(float)
    for a,b in combinations(flags,2):
        jaccard.loc[a,b] = jaccard.loc[b,a] = similarity(flags[a],flags[b])
    for tag in flags:
        jaccard.loc[tag,tag] = 1.
    intersections.to_csv(OUT/f"{grain}_intersections.csv")
    jaccard.to_csv(OUT/f"{grain}_jaccard.csv")
    save("pareto_overlap",[dict(frontier=col,tag=t,frontier_units=int(df[col].sum()),
        tagged_comparable=int((flags[t] & df[col].notna()).sum()),intersection=int((flags[t] & df[col]).sum()),
        jaccard=similarity(flags[t] & df[col].notna(),df[col].fillna(False)))
        for col in df.filter(regex="^pareto_") for t in flags])
    rows = []
    for parameter,values in GRID.items():
        if parameter=="low_share" and not hot:
            continue
        for value in values:
            test, extreme = rules(df,hot,**{**BASE,parameter:value})
            tags = dict(multi=["multi_metric"],extreme=["single_extreme","any_extreme"],
                        exposure=["high_exposure"],ratio=["concentrated"],low_share=["verify"])[parameter]
            if not hot and parameter in ["multi","extreme"]:
                tags.append("verify")
            for tag in tags:
                mask = extreme if tag=="any_extreme" else test[tag].fillna(False)
                base = df.any_extreme if tag=="any_extreme" else flags[tag]
                rows.append(dict(parameter=parameter,value=value,baseline=value==BASE[parameter],tag=tag,
                    cutoff=df.population.quantile(value/100) if parameter=="exposure" else value,
                    jaccard=similarity(mask,base),**stats(mask)))
    save("sensitivity",rows)
    return frequency,pd.DataFrame(rows),jaccard


def configuration(p,h):
    common = dict(multi_metric="At least two adverse midpoint percentiles >= 75",
                  single_extreme="Exactly one adverse midpoint percentile >= 95")
    parent = dict(**common, high_exposure="Lower Network Performance AND known residents >= P75",
        concentrated="Any D child membership with parent concentration ratio > 1",
        isolated="IF-A adverse AND D fraction == 0 AND E fraction == 0",
        verify="Low AND (multi_metric OR any_extreme OR IF-A adverse OR Lower Network Performance)")
    hotspot = dict(**common, high_exposure="Known residents >= P75",
        concentrated="Parent concentration ratio > 1",
        adverse_concentration="Adverse parent percentage >= P75 of strictly positive hotspot percentages",
        verify="Low distinct parent share > 0.5")
    config = dict(version=1, quarter="2025Q1", thresholds=BASE, sensitivity=GRID,
        operators=dict(multi=">=",extreme=">=",exposure=">=",ratio=">",low_share=">",adverse_pct=">="),
        ranks="100 * (strictly better + half tied) / N per metric. Lower speeds and higher latency are adverse.",
        exposure="Linear quantile among known residents in each reference group",
        missing="Unknown population yields null exposure and Pareto membership. Filters match only true flags.",
        reliability="Hotspot summaries count distinct parents per hotspot. A contributor can appear in multiple hotspots.",
        any_extreme="At least one adverse rank >= 95. Auxiliary indicator excluded from tag_count.",
        support_warning_lt10="Fewer than 10 distinct parents, exploratory support warning only",
        parents_reference="14662 Low+ parents", hotspots_reference="213 D hotspots using distinct-parent medians",
        parents_population_cutoff=p.population_cutoff.iloc[0],hotspots_population_cutoff=h.population_cutoff.iloc[0],
        adverse_pct_cutoff=h.adverse_pct_cutoff.iloc[0])
    for name,definitions in [("parents",parent),("hotspots",hotspot)]:
        config[name] = {t:dict(column="tag_"+t,name=NAMES[t],definition=v) for t,v in definitions.items()}
    (OUT/"tag_config.json").write_text(json.dumps(config,indent=2),encoding="utf8")


def cases_for(df,hot):
    if hot:
        cases = df[df.hotspot_id.isin(["D-002","D-011","D-185"])].copy()
        cases["warning"] = np.where(cases.support_warning_lt10,"Fewer than 10 contributing parents","")
    else:
        audit = pd.read_csv(AUDIT/"isolated_case_audit.csv",dtype={"quadkey":str})
        cases = df.merge(audit[["quadkey","leave_one_out_below_reporting_score"]],on="quadkey",validate="1:1")
        cases["warning"] = np.where(cases.leave_one_out_below_reporting_score.gt(0),
                                    "Sensitive to individual-child removal","")
    assert len(cases)==(3 if hot else 6)
    grain = "hotspots" if hot else "parents"
    cases.drop(columns=["geometry","original_measured_child_ids"],errors="ignore").to_csv(OUT/f"{grain}_cases.csv",index=False)
    return cases


def validate(p,h,c,before):
    checks = {}
    def check(name,ok):
        checks[name] = "PASS" if ok else "FAIL"
    check("eligible parents",len(p)==14662 and p.quadkey.is_unique)
    check("primary hotspots",len(h)==213 and h.hotspot_id.is_unique)
    check("isolated",p.tag_isolated.sum()==86 and p.tag_isolated.eq(p.adverse_anomaly & p.outside_both_hotspot_footprints).all())
    check("unknown population",p.population.isna().sum()==2 and p.tag_high_exposure.isna().equals(p.population.isna()))
    check("unique child footprints",len(c)==39044 and c.source_quadkey.is_unique)
    check("support",h.support_warning_lt10.eq(h.distinct_parents<10).all())
    for df,hot in [(p,False),(h,True)]:
        grain = "hotspots" if hot else "parents"
        metrics = ["median_parent_"+m for m in METRICS] if hot else METRICS
        ranks = (df[metrics]*[-1,-1,1]).rank(method="average").sub(.5)*100/len(df)
        check(grain+" rank reference and ties",np.allclose(ranks,df[RANKS]))
        check(grain+" population reference",df.population_cutoff.eq(np.percentile(df.population.dropna(),75)).all())
        key,child_key = ("hotspot_id","d_hotspot_id") if hot else ("quadkey","adaptive_key")
        grouped = c.groupby(child_key)[["population","pakistan_area_km2"]].sum(min_count=1).reindex(df[key])
        area = "measured_area_km2" if hot else "pakistan_area_km2"
        check(grain+" conservation",np.allclose(grouped.population,df.population,equal_nan=True)
              and np.allclose(grouped.pakistan_area_km2,df[area]))
        tags = [t for t in NAMES if "tag_"+t in df]
        check(grain+" AND OR",all(
            select(df,[a,b],mode).eq(op(df["tag_"+a].fillna(False),df["tag_"+b].fillna(False))).all()
            for a,b in combinations(tags,2) for mode,op in [("AND",np.logical_and),("OR",np.logical_or)]))
        restored = gpd.read_parquet(OUT/f"{grain}_v1.parquet")
        check(grain+" readback",restored.drop(columns="geometry").equals(df.drop(columns="geometry"))
              and restored.geometry.geom_equals_exact(df.geometry,0).all() and restored.crs==df.crs)
        test = df.iloc[:3].copy()
        test[RANKS] = np.array([[75,75,95],[95,95,74],[74.99,94.99,0]])
        test["population"] = 20.
        test["parent_concentration_ratio" if hot else "maximum_d_ratio"] = [1,1.01,.99]
        if hot:
            test["low_share"] = [.5,.51,.49]
            test["adverse_pct"] = [20.,20.,0.]
        else:
            test["network_profile"] = LOWER
        flags,any_extreme = rules(test,hot)
        check(grain+" boundaries",flags.multi_metric.tolist()==[True,True,False]
              and flags.single_extreme.tolist()==[True,False,False] and any_extreme.tolist()==[True,True,False]
              and flags.concentrated.tolist()==[False,True,False] and flags.high_exposure.all()
              and (not hot or (flags.verify.tolist()==[False,True,False] and flags.adverse_concentration.tolist()==[True,True,False])))
    check("config and CSV readback",json.loads((OUT/"tag_config.json").read_text())["version"]==1
          and all(len(pd.read_csv(path)) for path in OUT.glob("*.csv")))
    check("protected artifacts",before==snapshot())
    (OUT/"protected_sha256.json").write_text(json.dumps(before,indent=2),encoding="utf8")
    result = dict(checks=checks,protected_files=len(before),warnings={
        "small_support":"WARN","hotspots_lt10":int(h.support_warning_lt10.sum()),
        "Jhal Magsi":"WARN — sensitive to individual-child removal"})
    (OUT/"validation.json").write_text(json.dumps(result,indent=2),encoding="utf8")
    return result


