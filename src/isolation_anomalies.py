"""Performance-only and population-context Isolation Forest experiments."""

from dataclasses import dataclass
from pathlib import Path
from time import perf_counter

import geopandas as gpd
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.model_selection import KFold
from sklearn.neighbors import BallTree

from . import dbscan_hotspots as db
from .hdbscan_hotspots import density_band

OUTPUT = db.PROCESSED / "isolation_forest"
METRICS = ["avg_d_mbps", "avg_u_mbps", "avg_lat_ms"]
DENSITY = "population_density"
DIRECTION = pd.Series([-1.,-1.,1.],index=METRICS)
RESIDUALS = ["download_deficit","upload_deficit","latency_excess"]
LOG_METRICS = ["avg_d_mbps","avg_lat_ms"]
CONFIG = {"n_estimators":300,"max_samples":256,"max_features":1.0,
          "contamination":"auto","bootstrap":False,"random_state":42,"n_jobs":-1}
RATES = [1,2.5,5,7.5,10]
SEEDS = [42,123,2025,2026]
TYPES = ["Adverse","Favourable","Mixed","Ambiguous or context-dominated"]
PRIMARY_RATE = 5


def load_data():
    source = db.PROCESSED/"adaptive_sampling"
    parents = db.attach_profiles(
        db.read_units(source/"adaptive_units.parquet"),source/"kmeans_network_profiles.csv"
    ).sort_index()
    d_dir = db.OUTPUT/"parent_aware"
    e_dir = db.OUTPUT/"hdbscan_experiment"
    children = gpd.read_parquet(d_dir/"parent_aware_clustered_units.parquet").set_geometry("pakistan_geometry")
    ids = db.CHILD_KEYS
    children = children.rename(columns={"hotspot_id":"d_hotspot_id"})
    e_child = pd.read_parquet(e_dir/"hdbscan_measured_children.parquet",columns=ids+["adaptive_key","hotspot_id"])
    e_child = e_child.rename(columns={"adaptive_key":"e_adaptive_key","hotspot_id":"e_hotspot_id"})
    children = children.merge(e_child,on=ids,validate="one_to_one",how="left")
    assert len(children)==len(e_child)==57105 and children.adaptive_key.equals(children.e_adaptive_key)
    assert not children.duplicated(ids).any() and children.crs.to_epsg()==4326
    assert (children.geometry.is_valid & ~children.geometry.is_empty).all()
    children = children.drop(columns=["e_adaptive_key","label_c","role_c","saved_parent"])
    children["d_member"] = children.d_hotspot_id.notna()
    children["e_member"] = children.e_hotspot_id.notna()
    children["both_member"] = children.d_member & children.e_member
    children["either_member"] = children.d_member | children.e_member
    children["spatial_evidence"] = np.select(
        [children.both_member,children.d_member,children.e_member],["D and E","D only","E only"],default="Neither"
    )
    grouped = children.groupby(["adaptive_key","quarter"])
    fractions = grouped[["d_member","e_member","both_member","either_member"]].mean().rename_axis(db.KEYS)
    fractions = fractions.add_suffix("_child_fraction")
    check = grouped.agg(children=("tests","size"),tests=("tests","sum"),
                        area=("pakistan_area_km2","sum"),population=("population",lambda v:v.sum(min_count=1)))
    check.index=check.index.set_names(db.KEYS)
    check=check.reindex(parents.index)
    for child, parent in [("children","measured_child_tiles"),("tests","tests"),
                          ("area","pakistan_area_km2"),("population","population")]:
        np.testing.assert_allclose(check[child],parents[parent],equal_nan=True)
    parents=parents.join(fractions,validate="one_to_one")
    assert parents.d_member_child_fraction.between(0,1).all()
    assert parents.e_member_child_fraction.isin([0,1]).all()
    districts=gpd.read_file(db.DATA/"geoBoundaries-PAK-ADM2.geojson").to_crs(4326)
    names=children[["district_id","district_name"]].drop_duplicates().set_index("district_id").district_name
    children["province"]=children.district_id.map(districts.set_index("shapeID").ADM1_NAME)
    areas=children.groupby(["adaptive_key","quarter","district_id"]).pakistan_area_km2.sum().reset_index()
    largest=areas.sort_values(["pakistan_area_km2","district_id"],ascending=[False,True]).drop_duplicates(
        ["adaptive_key","quarter"]
    ).set_index(["adaptive_key","quarter"]).district_id.rename_axis(db.KEYS)
    parents["district_id"]=largest.reindex(parents.index)
    parents["district_name"]=parents.district_id.map(names)
    parents["province"]=parents.district_id.map(districts.set_index("shapeID").ADM1_NAME)
    eligible=parents.loc[parents.meets_modelling_threshold].copy()
    assert len(parents)==28202 and len(eligible)==14662 and eligible.network_profile.notna().all()
    rad=db.coordinates(eligible)
    neighbours=BallTree(rad,metric="haversine").query_radius(rad,r=3/db.EARTH_RADIUS_KM,count_only=True)-1
    parents["eligible_neighbours_3km"]=pd.Series(neighbours,index=eligible.index,dtype="Int64")
    parents["density_band"]=density_band(parents.population_density)
    return parents,children,districts


def finite_rows(data, features):
    return pd.Series(np.isfinite(data[features].to_numpy(dtype=float)).all(axis=1),index=data.index)


def performance(data, transform):
    values=data[METRICS].astype(float).copy()
    if transform=="log":
        values[LOG_METRICS]=np.log1p(values[LOG_METRICS])
    return values


def fit_reference(data, minimum_per_group=100):
    """Robust out-of-fold medians in 12 log-density quantile bands."""
    density=np.log1p(data[DENSITY])
    cuts=np.unique(np.quantile(density,np.linspace(0,1,13)[1:-1]))
    bands=np.searchsorted(cuts,density,side="right")
    records,expected,constant=[],np.empty((len(data),len(METRICS))),np.empty((len(data),len(METRICS)))
    for fold,(train,test) in enumerate(KFold(n_splits=5,shuffle=True,random_state=42).split(data)):
        train_values=data.iloc[train][METRICS].assign(band=bands[train])
        medians=train_values.groupby("band")[METRICS].median()
        sizes=train_values.groupby("band").size()
        if sizes.min()<minimum_per_group or len(sizes)!=len(cuts)+1:
            raise ValueError("Insufficient empirical support in a contextual density band.")
        expected[test]=medians.loc[bands[test]].to_numpy()
        constant[test]=train_values[METRICS].median().to_numpy()
        records.extend({"fold":fold,"band":int(group),"training_parents":int(count)}
                       for group,count in sizes.items())
    full_medians=data[METRICS].assign(band=bands).groupby("band")[METRICS].median()
    expected=pd.DataFrame(expected,index=data.index,columns=METRICS)
    error=(data[METRICS]-expected).abs().median()
    baseline_error=(data[METRICS]-constant).abs().median()
    diagnostics=pd.DataFrame({"density_band_median_absolute_error":error,"global_median_absolute_error":baseline_error})
    return {"cuts":cuts,"medians":full_medians},expected,diagnostics,pd.DataFrame(records)


def expected_performance(data, reference):
    bands=np.searchsorted(reference["cuts"],np.log1p(data[DENSITY]),side="right")
    return pd.DataFrame(reference["medians"].loc[bands].to_numpy(),index=data.index,columns=METRICS)


def directed_residuals(data, expected, transform="raw"):
    residual=(performance(data,transform)-performance(expected,transform))*DIRECTION
    residual.columns=RESIDUALS
    return residual


def matrix(data, variant, transform, expected=None, residual_scale=None):
    values=performance(data,transform)
    if variant=="IF-B":
        values=values.assign(log_population_density=np.log1p(data[DENSITY]))
    elif variant=="IF-C":
        values=directed_residuals(data,expected,transform)
        scale=residual_scale if residual_scale is not None else (values.quantile(.75)-values.quantile(.25))
        if not scale.gt(0).all():
            raise ValueError("Contextual residual IQR must be positive.")
        values=values/scale
        return values,scale
    return values,None


@dataclass
class Fit:
    model: IsolationForest
    scores: pd.DataFrame
    elapsed: float


def predict(model, inputs):
    score=model.score_samples(inputs)
    return pd.DataFrame({"score_samples":score,"decision_function":model.decision_function(inputs),
                         "anomaly_score":-score},index=inputs.index)


def fit_forest(inputs, **updates):
    if inputs.empty or not np.isfinite(inputs.to_numpy()).all():
        raise ValueError("Isolation Forest requires a finite feature matrix.")
    parameters={**CONFIG,**updates}
    t=perf_counter()
    model=IsolationForest(**parameters).fit(inputs)
    scores=predict(model,inputs)
    return Fit(model,scores,perf_counter()-t)


def top_index(scores, rate):
    """Fixed investigation budget; equal scores use canonical ascending keys."""
    return scores.sort_index().nlargest(int(np.ceil(len(scores)*rate/100)),keep="first").index


def compare_scores(name, baseline, candidate):
    common=baseline.index.intersection(candidate.index)
    left,right=baseline.loc[common],candidate.loc[common]
    result={"comparison":name,"shared_parents":len(common),"spearman":left.corr(right,method="spearman")}
    for rate in RATES:
        a,b=top_index(left,rate),top_index(right,rate)
        result[f"top_{rate:g}_jaccard"]=len(a.intersection(b))/len(a.union(b))
    return result


def directional(values, quantile=.1, reference=None):
    """Apply meaningful signed tails relative to a frozen training reference."""
    population=values if reference is None else reference
    limits=population.quantile([quantile,1-quantile])
    adverse=values.ge(limits.iloc[1]) & values.gt(0) if list(values)==RESIDUALS else values.ge(limits.iloc[1])
    favourable=values.le(limits.iloc[0]) & values.lt(0) if list(values)==RESIDUALS else values.le(limits.iloc[0])
    categories=np.select(
        [adverse.any(axis=1)&favourable.any(axis=1),adverse.any(axis=1),favourable.any(axis=1)],
        ["Mixed","Adverse","Favourable"],default="Ambiguous or context-dominated",
    )
    result=pd.DataFrame({"direction":categories,"adverse_metrics":adverse.sum(axis=1),
                         "favourable_metrics":favourable.sum(axis=1)},index=values.index)
    result["adverse_metric_names"]=pd.Series([" | ".join(adverse.columns[row]) or pd.NA for row in adverse.to_numpy()],
                                                  index=values.index,dtype="string")
    return result


def coverage(frame):
    return {"parents":len(frame),"original_children":int(frame.measured_child_tiles.sum()),
            "measured_area_km2":frame.pakistan_area_km2.sum(),
            "estimated_residents":frame.population.sum(min_count=1),
            "districts":frame.district_id.nunique()}


def protect_files():
    from hashlib import file_digest
    roots=[db.PROCESSED/"adaptive_sampling",db.OUTPUT]
    paths=[p for root in roots for p in root.rglob("*") if p.is_file()]
    paths += [db.PROCESSED/"pakistan_telecom.parquet",db.DATA/"ookla_pakistan.parquet",
              db.PROCESSED/"zoom15_eda/pakistan_telecom.parquet"]
    result={}
    for path in sorted(set(paths)):
        with path.open("rb") as file:
            result[str(path.relative_to(db.ROOT))]=file_digest(file,"sha256").hexdigest()
    return result

def diagnose(eligible, complete, expected, context_diagnostics, fold_support):
    """Review the measured feature distribution before training."""
    cols=METRICS+[DENSITY,"speed_ratio","tests","devices_upper_bound","tests_per_1000_people",
                  "pakistan_area_km2"]
    source=eligible[cols]
    clean=source.replace([np.inf,-np.inf],np.nan)
    stats=clean.describe(percentiles=[.01,.1,.5,.9,.99]).T
    stats=stats.assign(missing=source.isna().sum(),infinite=np.isinf(source).sum(),
                       zeros=clean.eq(0).sum(),skew=clean.skew()).rename_axis("feature").reset_index()
    missing=eligible.loc[~eligible.index.isin(complete.index),[DENSITY,"tests_per_1000_people",
        "population","district_name",*METRICS]].reset_index(drop=True).join(
        eligible.index[~eligible.index.isin(complete.index)].to_frame(index=False)
    )
    return {
        "feature_diagnostics":stats, "feature_missing_context":missing,
        "feature_pearson":clean.corr().rename_axis("feature").reset_index(),
        "feature_spearman":clean.corr(method="spearman").rename_axis("feature").reset_index(),
        "context_baseline_diagnostics":context_diagnostics.rename_axis("feature").reset_index(),
        "context_fold_support":fold_support,
        "context_residual_summary":directed_residuals(complete,expected).describe().T.rename_axis("feature").reset_index(),
    }


def evaluate_models(eligible,complete,expected):
    matrices,scales,models={}, {}, {}
    directions={}
    for variant in ["IF-A","IF-B","IF-C"]:
        available=eligible if variant=="IF-A" else complete
        directions[variant]=directed_residuals(complete,expected) if variant=="IF-C" else available[METRICS]*DIRECTION
        for transform in ("raw","log"):
            inputs,scale=matrix(available,variant,transform,expected)
            matrices[variant,transform],scales[variant,transform]=inputs,scale
            models[variant,transform]=fit_forest(inputs)
    # A is also trained on exactly the common complete-case population.
    common_a=fit_forest(matrices["IF-A","raw"].loc[complete.index])
    common={"IF-A":common_a,**{v:models[v,"raw"] for v in ("IF-B","IF-C")}}
    # Evaluate parameter changes individually against the full-population A baseline.
    settings=[("Baseline",{}),("Trees 100",{"n_estimators":100}),("Trees 500",{"n_estimators":500})]
    settings += [(f"Samples {n}",{"max_samples":n}) for n in (128,512,1024)]
    settings += [("Feature fraction 0.67",{"max_features":.67})]
    baseline=models["IF-A","raw"].scores.anomaly_score
    parameter=[]
    for name,kwargs in settings:
        fitted=fit_forest(matrices["IF-A","raw"],**kwargs) if kwargs else models["IF-A","raw"]
        parameter.append({
            **compare_scores(name,baseline,fitted.scores.anomaly_score),
            **{key:fitted.model.get_params()[key] for key in ("n_estimators","max_samples","max_features","random_state")},
            "fit_seconds":fitted.elapsed,
        })
    seed_rows=[]
    seed_models={}
    threshold_rows, criterion_rows=[],[]
    predictions={}
    density_limits=complete[DENSITY].quantile([.01,.99])
    for variant in ("IF-A","IF-B","IF-C"):
        inputs=matrices[variant,"raw"]
        current=models[variant,"raw"]
        scores=current.scores.anomaly_score
        seed_models[variant]={42:current}
        for seed in SEEDS[1:]:
            other=fit_forest(inputs,random_state=seed)
            seed_models[variant][seed]=other
            seed_rows.append({"variant":variant,"seed":seed,**compare_scores(
                f"Seed {seed} vs 42",scores,other.scores.anomaly_score)})
        direction=directional(directions[variant])
        table=current.scores.join(direction)
        table["percentile"]=100*scores.rank(method="average",pct=True)
        table["density_tail"]=eligible.loc[table.index,DENSITY].le(density_limits.iloc[0]) | (
            eligible.loc[table.index,DENSITY].ge(density_limits.iloc[-1]))
        for rate in RATES:
            ids=top_index(scores,rate)
            table[f"top_{rate:g}_flag"]=table.index.isin(ids)
            frame=eligible.loc[ids]
            counts=direction.loc[ids].direction.value_counts()
            reliability=frame.observation_reliability.value_counts()
            jaccards=[]
            for seed in SEEDS[1:]:
                other=top_index(seed_models[variant][seed].scores.anomaly_score,rate)
                jaccards.append(len(ids.intersection(other))/len(ids.union(other)))
            threshold_rows.append({"variant":variant,"budget_pct":rate,**coverage(frame),
                "adverse_pct":100*counts.get("Adverse",0)/len(ids),
                "sparse_parents":int(frame.eligible_neighbours_3km.le(5).sum()),
                "below_500_parents":int(frame[DENSITY].lt(500).sum()),
                "mean_seed_jaccard":np.mean(jaccards),
                **{f"type_{v.lower().replace(' ','_')}":int(counts.get(v,0)) for v in TYPES},
                **{f"reliability_{v.lower()}":int(reliability.get(v,0)) for v in db.ELIGIBLE},
            })
        boolean_columns=["density_tail",*[f"top_{rate:g}_flag" for rate in RATES]]
        table[boolean_columns]=table[boolean_columns].astype("boolean")
        predictions[variant]=table
        top=top_index(scores,PRIMARY_RATE)
        for tail in (.05,.10,.15):
            types=directional(directions[variant],quantile=tail).loc[top].direction.value_counts()
            criterion_rows.extend({"variant":variant,"direction_tail":tail,"direction":label,"units":int(types.get(label,0))}
                                  for label in TYPES)
    rankings=[]
    for a,b in [("IF-A","IF-B"),("IF-A","IF-C"),("IF-B","IF-C")]:
        rankings.append(compare_scores(f"{a} vs {b} common fit",common[a].scores.anomaly_score,common[b].scores.anomaly_score))
    rankings.append(compare_scores("IF-A full vs common refit",baseline,common_a.scores.anomaly_score))
    transform_rows, config_rows, density_compare=[],[],[]
    common_flags={}
    absolute=directional(complete[METRICS]*DIRECTION)
    empirical=directional(directed_residuals(complete,expected))
    for variant in ("IF-A","IF-B","IF-C"):
        raw=models[variant,"raw"].scores.anomaly_score
        logged=models[variant,"log"].scores.anomaly_score
        transform_rows.append(compare_scores(f"{variant} raw vs log",raw,logged))
        for label, scores in [("raw",raw),("log",logged)]:
            ids=top_index(scores,PRIMARY_RATE)
            # Keep the direction reference fixed across transforms.
            touch=eligible.loc[ids].assign(density_band=density_band(eligible.loc[ids,DENSITY]))
            for band,g in touch.groupby("density_band",observed=True):
                density_compare.append({"variant":variant,"transform":label,"density_band":band,
                    "flagged":len(g),"adverse":int(predictions[variant].loc[g.index].direction.eq("Adverse").sum())})
        score=common[variant].scores.anomaly_score
        top=top_index(score,PRIMARY_RATE)
        common_flags[variant]=top
        selected=complete.loc[top]
        config_rows.append({"variant":variant,"common_fit_parents":len(score),**coverage(selected),
            "absolute_adverse":int(absolute.loc[top].direction.eq("Adverse").sum()),
            "contextual_adverse":int(empirical.loc[top].direction.eq("Adverse").sum()),
            "absolute_ambiguous":int(absolute.loc[top].direction.eq("Ambiguous or context-dominated").sum()),
            "density_tail":int(predictions[variant].loc[top].density_tail.sum()),
            "median_density":selected[DENSITY].median(),
            **{f"median_{column}":selected[column].median() for column in METRICS},
            **{f"reliability_{label.lower()}":int(selected.observation_reliability.eq(label).sum()) for label in db.ELIGIBLE},
        })
    adverse_sets={v:set(idx[directional(directions[v]).loc[idx].direction.eq("Adverse")])
                  for v,idx in common_flags.items()}
    shared_rows=[]
    for v in adverse_sets:
        others=set.union(*(adverse_sets[k] for k in adverse_sets if k!=v))
        shared_rows.append({"variant":v,"adverse":len(adverse_sets[v]),
            "shared_with_any_other":len(adverse_sets[v]&others),"model_specific_adverse":len(adverse_sets[v]-others)})
    b_only=common_flags["IF-B"].difference(common_flags["IF-A"])
    b_details=predictions["IF-B"].loc[b_only].join(complete[[DENSITY,"district_name",*METRICS]])
    b_details=b_details.assign(absolute_ambiguous=absolute.loc[b_only].direction.eq(
        "Ambiguous or context-dominated")).reset_index()
    tables={
        "parameter_evaluation":pd.DataFrame(parameter),"seed_stability":pd.DataFrame(seed_rows),
        "model_rank_comparisons":pd.DataFrame(rankings),"transform_sensitivity":pd.DataFrame(transform_rows),
        "transform_density_retention":pd.DataFrame(density_compare),
        "threshold_sensitivity":pd.DataFrame(threshold_rows),"direction_threshold_sensitivity":pd.DataFrame(criterion_rows),
        "feature_configurations":pd.DataFrame(config_rows),"shared_adverse_anomalies":pd.DataFrame(shared_rows),
        "if_b_only_context_diagnostics":b_details,
    }
    return models,matrices,scales,predictions,tables


def synthetic_diagnostics(complete,reference,models,scales):
    """Score controlled variations of ordinary real rows only after fitting."""
    baseline=complete
    central=baseline[DENSITY].between(*baseline[DENSITY].quantile([.3,.7]))
    for metric in METRICS:
        central &= baseline[metric].between(*baseline[metric].quantile([.25,.75]))
    base=baseline.loc[central].sample(n=min(100,int(central.sum())),random_state=42)
    trials={
        "Extreme low download":{"avg_d_mbps":.03},
        "Extreme low upload":{"avg_u_mbps":.03},
        "Extreme high latency":{"avg_lat_ms":8},
        "Combined adverse":{"avg_d_mbps":.05,"avg_u_mbps":.05,"avg_lat_ms":6},
        "Unusually favourable":{"avg_d_mbps":8,"avg_u_mbps":8,"avg_lat_ms":.10},
        "Density only: low":{DENSITY:.001},
        "Density only: high":{DENSITY:30},
    }
    rows=[]
    for variant in ("IF-A","IF-B","IF-C"):
        fit=models[variant,"raw"]
        inputs,_=matrix(base,variant,"raw",expected_performance(base,reference),scales[variant,"raw"])
        baseline_score=predict(fit.model,inputs).anomaly_score
        for name,changes in trials.items():
            varied=base.copy()
            for metric,factor in changes.items():
                varied[metric]=varied[metric]*factor
            feature,_=matrix(varied,variant,"raw",expected_performance(varied,reference),scales[variant,"raw"])
            delta=predict(fit.model,feature).anomaly_score-baseline_score
            expected_behavior=("Exactly unchanged for IF-A; contextual response possible"
                               if name.startswith("Density") else "Unusual performance can raise anomaly scores")
            rows.append({"variant":variant,"case":name,"cases":len(delta),
                         "expected_behavior":expected_behavior,"median_score_change":delta.median(),
                         "pct_score_increased":100*delta.gt(0).mean(),
                         "all_scores_unchanged":np.allclose(delta,0,atol=1e-12,rtol=0)})
    return pd.DataFrame(rows)

def integrate(parents,children,predictions,expected):
    """Join parent assessments to disjoint measured child footprints."""
    scored=parents.copy()
    for variant,output in predictions.items():
        prefix=variant.lower().replace("-","")+"_"
        scored=scored.join(output.add_prefix(prefix),validate="one_to_one")
    scored=scored.join(expected.add_prefix("expected_"),validate="one_to_one")
    scored=scored.join(directed_residuals(scored.loc[expected.index],expected),validate="one_to_one")
    scored["anomaly_flag"]=scored.ifa_top_5_flag.fillna(False).astype(bool)
    scored["anomaly_type"]=scored.ifa_direction.where(scored.anomaly_flag)
    scored["adverse_anomaly"]=scored.anomaly_type.eq("Adverse")
    scored["outside_both_hotspot_footprints"]=scored.either_member_child_fraction.eq(0)
    child_ids=children.groupby(["adaptive_key","quarter"]).source_quadkey.agg("|".join).rename_axis(db.KEYS)
    scored["original_measured_child_ids"]=child_ids.reindex(scored.index)
    d_points=children.loc[children.d_member]
    nearest=BallTree(db.coordinates(d_points),metric="haversine").query(db.coordinates(children),k=1)[0][:,0]
    children=children.assign(distance_to_nearest_d_child_km=nearest*db.EARTH_RADIUS_KM)
    distance=children.groupby(["adaptive_key","quarter"]).distance_to_nearest_d_child_km.min().rename_axis(db.KEYS)
    scored["nearest_d_child_km"]=distance.reindex(scored.index)
    flags=["anomaly_flag","anomaly_type","adverse_anomaly","ifa_percentile","ifa_anomaly_score",
           "ifc_percentile","outside_both_hotspot_footprints","nearest_d_child_km","district_name"]
    child_output=children.join(scored[flags].rename(columns={"district_name":"dominant_parent_district"}),
                               on=["adaptive_key","quarter"],validate="many_to_one")
    assert len(child_output)==len(children)
    return scored,child_output


def strata_summary(eligible):
    frame=eligible.assign(
        sampling_neighbourhood=np.where(eligible.eligible_neighbours_3km.le(5),"Sparse (0–5)","Denser (6+)"),
        test_band=pd.cut(eligible.tests,[0,5,20,50,np.inf],right=False,labels=["Below 5","5–19","20–49","50+"]),
        device_upper_band=pd.cut(eligible.devices_upper_bound,[0,3,5,10,np.inf],right=False,labels=["Below 3","3–4","5–9","10+"]),
        device_lower_band=pd.cut(eligible.devices_lower_bound,[0,3,5,10,np.inf],right=False,labels=["Below 3","3–4","5–9","10+"]),
    )
    result=[]
    for field in ["density_band","sampling_neighbourhood","zoom_level","district_name","province",
                  "observation_reliability","test_band","device_upper_band","device_lower_band"]:
        for label,group in frame.groupby(field,observed=True,dropna=False):
            flagged=group.loc[group.anomaly_flag]
            adverse=group.loc[group.adverse_anomaly]
            result.append({"stratum_type":field,"stratum":str(label),"eligible_parents":len(group),
                           "flagged_parents":len(flagged),"adverse_parents":len(adverse),
                           "anomaly_rate_pct":100*len(flagged)/len(group),
                           "adverse_rate_pct":100*len(adverse)/len(group),**coverage(flagged),
                           "adverse_outside_both":int(adverse.outside_both_hotspot_footprints.sum())})
    return pd.DataFrame(result)


def spatial_summaries(parents,children,eligible):
    profile_group=np.select([eligible.adverse_anomaly,eligible.anomaly_flag],
                            ["Adverse anomaly","Other anomaly"],default="Not flagged")
    kmeans=pd.crosstab(eligible.network_profile,profile_group).reset_index()
    lookup=parents[METRICS+["ifa_percentile","adverse_anomaly","density_band","observation_reliability"]]
    base=children.loc[children.network_profile.notna()].copy()
    # The source adaptive profile is missing for ineligible children.
    assert len(base)==int(eligible.measured_child_tiles.sum())
    rows,distributions=[],[]
    for category,group in base.groupby("spatial_evidence"):
        keys=pd.MultiIndex.from_frame(group[["adaptive_key","quarter"]].drop_duplicates())
        unique=lookup.loc[keys]
        adverse=group.loc[group.adverse_anomaly]
        rows.append({"spatial_evidence":category,**db.measured_totals(group),
            "distinct_adaptive_parents":len(unique),
            "distinct_adverse_parents":int(unique.adverse_anomaly.sum()),
            "adverse_children":len(adverse),"adverse_km2":adverse.pakistan_area_km2.sum(),
            "adverse_estimated_residents":adverse.population.sum(min_count=1),
            **{f"median_parent_{col}":unique[col].median() for col in METRICS}})
        for field in ["density_band","observation_reliability"]:
            for value,count in unique[field].value_counts(dropna=False).items():
                distributions.append({"spatial_evidence":category,"stratum_type":field,
                                      "stratum":str(value),"distinct_parents":int(count)})
    summaries=[]
    for method,field in [("D primary","d_hotspot_id"),("E exploratory","e_hotspot_id")]:
        path=(db.OUTPUT/"parent_aware/parent_aware_hotspot_summary.csv" if field=="d_hotspot_id"
              else db.OUTPUT/"hdbscan_experiment/hdbscan_hotspot_summary.csv")
        concentration=pd.read_csv(path).set_index("hotspot_id").parent_concentration_ratio
        for hotspot,group in base.loc[base[field].notna()].groupby(field):
            keys=pd.MultiIndex.from_frame(group[["adaptive_key","quarter"]].drop_duplicates())
            unique=lookup.loc[keys]
            summaries.append({"method":method,"hotspot_id":hotspot,
                "distinct_parents":len(unique),"adverse_parents":int(unique.adverse_anomaly.sum()),
                "adverse_pct":100*unique.adverse_anomaly.mean(),
                "median_anomaly_percentile":unique.ifa_percentile.median(),
                "max_anomaly_percentile":unique.ifa_percentile.max(),
                "parent_concentration_ratio":concentration.loc[hotspot],**db.measured_totals(group),
                **{f"median_parent_{column}":unique[column].median() for column in METRICS}})
    spatial=pd.DataFrame(rows)
    assert spatial.original_measured_tiles.sum()==len(base)
    assert np.isclose(spatial.measured_area_km2.sum(),base.pakistan_area_km2.sum())
    assert np.isclose(spatial.population.sum(),base.population.sum())
    return {"kmeans_integration":kmeans,"spatial_agreement":spatial,
            "spatial_agreement_strata":pd.DataFrame(distributions),"hotspot_anomaly_summary":pd.DataFrame(summaries)}


def reliability_sensitivity(eligible,inputs,primary):
    subset=eligible.loc[eligible.observation_reliability.isin(["Moderate","Higher"])]
    direction=eligible.ifa_direction
    fixed=primary.scores.anomaly_score.loc[subset.index]
    refit=fit_forest(inputs.loc[subset.index]).scores.anomaly_score
    comparison=pd.DataFrame([compare_scores("Moderate fixed vs refit",fixed,refit)])
    rows, distribution=[],[]
    for name,scores in [("Low+ full",primary.scores.anomaly_score),("Moderate+ fixed model",fixed),
                        ("Moderate+ refit",refit)]:
        ids=top_index(scores,PRIMARY_RATE)
        selected=eligible.loc[ids]
        adverse=selected.loc[direction.loc[ids].eq("Adverse")]
        rows.append({"scenario":name,"eligible_parents":len(scores),**coverage(selected),
            "adverse_parents":len(adverse),"adverse_area_km2":adverse.pakistan_area_km2.sum(),
            "adverse_population":adverse.population.sum(min_count=1),
            "below_500_flagged":int(selected[DENSITY].lt(500).sum()),
            "below_500_eligible":int(eligible.loc[scores.index,DENSITY].lt(500).sum()),
            "sparse_flagged":int(selected.eligible_neighbours_3km.le(5).sum()),
            "sparse_eligible":int(eligible.loc[scores.index,"eligible_neighbours_3km"].le(5).sum())})
        for zoom,group in eligible.loc[scores.index].groupby("zoom_level"):
            distribution.append({"scenario":name,"zoom_level":zoom,"eligible":len(group),
                                 "flagged":int(group.index.isin(ids).sum())})
    return {"reliability_sensitivity":pd.DataFrame(rows),"reliability_ranking_stability":comparison,
            "reliability_zoom_distribution":pd.DataFrame(distribution)}
