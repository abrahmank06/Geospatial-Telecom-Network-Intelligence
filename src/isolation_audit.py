"""Reproducibility and methodological checks for the finalized IF experiments."""

from hashlib import file_digest
from itertools import combinations
from pathlib import Path
from time import perf_counter

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from sklearn.ensemble import IsolationForest
from sklearn.model_selection import GroupKFold, KFold
from sklearn.neighbors import BallTree

from . import isolation_anomalies as a

OUT = a.db.PROCESSED / "isolation_forest_audit"
TOL = 1e-12
CASES = ["Barkhan", "Chagai", "Azad Kashmir", "Jhal Magsi", "Gujrat", "Jhelum"]


class Audit:
    """Accumulate explicit check outcomes for the final acceptance gate."""

    def __init__(self):
        self.rows = []

    def check(self, key, description, expected, observed, passed, resolution="", severity="critical"):
        self.rows.append({
            "check_id":key,"description":description,"expected":str(expected),"observed":str(observed),
            "status":"PASS" if passed else "FAIL","severity":severity,"resolution":resolution,
        })

    def warn(self,key,description,observed,resolution):
        self.rows.append({"check_id":key,"description":description,"expected":"Methodological disclosure",
                          "observed":str(observed),"status":"WARN","severity":"limitation","resolution":resolution})

    def frame(self):
        return pd.DataFrame(self.rows)


def hash_paths(paths):
    result={}
    for path in sorted(set(paths)):
        with path.open("rb") as handle:
            result[str(path.relative_to(a.db.ROOT))]=file_digest(handle,"sha256").hexdigest()
    return result


def protected_hashes():
    protected=a.protect_files()
    extra=[path for path in a.OUTPUT.rglob("*") if path.is_file()]
    extra += [a.db.DATA/name for name in [
        "2025-01-01_performance_mobile_tiles.parquet",
        "pak_pop_2025_CN_100m_R2024B_v1.tif","geoBoundaries-PAK-ADM2.geojson",
    ]]
    extra += [p for p in (a.db.ROOT/"notebooks").glob("*.ipynb") if not p.name.startswith("14_")]
    extra += [a.db.ROOT/"src"/"isolation_anomalies.py"]
    return {**protected,**hash_paths(extra)}


def reference_replay(complete, persisted, audit):
    """Independently reconstruct fold training groups and both error definitions."""
    density=np.log1p(complete[a.DENSITY])
    cuts=np.unique(np.quantile(density,np.linspace(0,1,13)[1:-1]))
    bands=np.searchsorted(cuts,density,side="right")
    reference_rows, diagnostics=[],[]
    # Group entire 0.5-degree geographic cells in the alternative protocol.
    groups=(np.floor(complete.centroid_lat*2).astype(int).astype(str)+"|"+
            np.floor(complete.centroid_lon*2).astype(int).astype(str))
    splitters={"Published random folds":KFold(n_splits=5,shuffle=True,random_state=42).split(complete),
               "Grouped 0.5-degree blocks":GroupKFold(n_splits=5).split(complete,groups=groups)}
    predictions={}
    for name,splits in splitters.items():
        local=np.full((len(complete),3),np.nan)
        global_=local.copy()
        folds=np.full(len(complete),-1)
        counts=np.zeros(len(complete),dtype=int)
        fallback=np.zeros(len(complete),dtype=bool)
        overlap=False
        for fold,(train,hold) in enumerate(splits):
            overlap |= bool(np.intersect1d(train,hold).size)
            if name.startswith("Grouped"):
                overlap |= bool(set(groups.iloc[train])&set(groups.iloc[hold]))
            values=complete.iloc[train][a.METRICS].assign(band=bands[train])
            global_median=values[a.METRICS].median().to_numpy()
            medians=values.groupby("band")[a.METRICS].median()
            support=values.groupby("band").size().reindex(np.arange(len(cuts)+1),fill_value=0)
            valid=medians.reindex(support.index).where(support.ge(100),axis=0)
            for col,metric in enumerate(a.METRICS):
                valid[metric]=valid[metric].fillna(global_median[col])
            local[hold]=valid.loc[bands[hold]].to_numpy()
            global_[hold]=global_median
            folds[hold]=fold
            counts[hold]+=1
            fallback[hold]=support.loc[bands[hold]].to_numpy()<100
            for band,n in support.items():
                reference_rows.append({"protocol":name,"fold":fold,"band":int(band),
                    "training_parents":int(n),"fallback_to_fold_global_median":bool(n<100)})
        audit.check("reference_"+("grouped" if name.startswith("Grouped") else "random"),
                    f"{name}: each reference uses other observations", "one held-out assignment, no overlap",
                    f"{int((counts==1).sum())} assigned once; overlap={overlap}",
                    (counts==1).all() and not overlap)
        truth=complete[a.METRICS].to_numpy()
        for col,metric in enumerate(a.METRICS):
            for kind,value in [("Density-band training median",local),("Global training median",global_)]:
                error=np.abs(truth[:,col]-value[:,col])
                diagnostics.append({"protocol":name,"metric":metric,"reference":kind,
                    "median_absolute_error":np.median(error),"mean_absolute_error":error.mean(),
                    "fallback_parents":int(fallback.sum()) if kind.startswith("Density") else 0})
        manifest=complete.index.to_frame(index=False).assign(protocol=name,fold=folds,band=bands,
                                                              block_id=groups.to_numpy(),used_fallback=fallback)
        predictions[name]=(pd.DataFrame(local,index=complete.index,columns=a.METRICS),manifest)
    random,random_fold=predictions["Published random folds"]
    observed=persisted.loc[complete.index,["expected_"+col for col in a.METRICS]]
    audit.check("reference_reproduced","OOF predictions match exported values","all 43,980 expected metric values",
                f"{np.isclose(random,observed,atol=TOL,rtol=0).sum()} matched",
                np.allclose(random,observed,atol=TOL,rtol=0))
    audit.check("reference_fallback","Published folds have sufficient support","no published fold used fallback",
                f"{random_fold.used_fallback.sum()} fallbacks",not random_fold.used_fallback.any(),
                "The published fit has a 100-parent gate. Only grouped sensitivity allows a training-fold global fallback.")
    independent=pd.DataFrame(diagnostics)
    rnd=independent.loc[independent.protocol.eq("Published random folds")]
    target={("avg_d_mbps","Density-band training median"):6.104,("avg_u_mbps","Density-band training median"):3.107,
            ("avg_lat_ms","Density-band training median"):6.,("avg_d_mbps","Global training median"):6.277,
            ("avg_u_mbps","Global training median"):3.201,("avg_lat_ms","Global training median"):6.}
    rounded={(row.metric,row.reference):round(row.median_absolute_error,3) for row in rnd.itertuples()}
    audit.check("reference_error_values","Published reference errors reproduce","six rounded median errors",
                rounded,rounded==target)
    audit.warn("metric_naming","Clarify historical reference error label",
               "Previously reported values are median absolute errors; MAE ordinarily means mean absolute error.",
               "Both statistics are exported; neither scoring model nor original artifacts were changed.")
    edges=pd.DataFrame({"band":range(len(cuts)+1),"density_lower":np.r_[0,np.expm1(cuts)],
                        "density_upper":np.r_[np.expm1(cuts),np.inf]})
    return random,{"context_reference_errors":independent,"context_density_edges":edges,
                   "context_fold_support":pd.DataFrame(reference_rows),
                   "context_fold_assignments":pd.concat([v[1] for v in predictions.values()],ignore_index=True)}


def direction_thresholds(eligible,complete,expected):
    absolute=eligible[a.METRICS]*a.DIRECTION
    residual=a.directed_residuals(complete,expected)
    rows=[]
    for name,values in [("Absolute",absolute),("Contextual",residual)]:
        lower,upper=values.quantile(.1),values.quantile(.9)
        for col in values:
            rows.append({"definition":name,"signed_metric":col,"favourable_tail_max":lower[col],
                         "adverse_tail_min":upper[col],"population":len(values),
                         "sign_required":name=="Contextual"})
    return absolute,residual,pd.DataFrame(rows)


def transformed(data, name):
    if name=="All log1p":
        return np.log1p(data[a.METRICS])
    return a.performance(data,"log" if name=="Selected log1p" else "raw")


def timed_fit(frame, trees=300, seed=42):
    started=perf_counter()
    model=IsolationForest(**{**a.CONFIG,"n_estimators":trees,"random_state":seed}).fit(frame)
    fit_seconds=perf_counter()-started
    started=perf_counter()
    scores=a.predict(model,frame).anomaly_score
    return model,scores,fit_seconds,perf_counter()-started


def transformation_audit(eligible,absolute,residual,raw_score):
    matrices={name:transformed(eligible,name) for name in ["Raw","Selected log1p","All log1p"]}
    models={}
    for name,frame in matrices.items():
        models[name]=timed_fit(frame)
    np.testing.assert_allclose(models["Raw"][1],raw_score,rtol=0,atol=TOL)
    direction=a.directional(absolute)
    contextual=a.directional(residual)
    top={name:a.top_index(values[1],5) for name,values in models.items()}
    summaries,statistics,cases,perturbation=[],[],[],[]
    typical=eligible.loc[eligible[a.DENSITY].between(*eligible[a.DENSITY].quantile([.3,.7]))]
    for metric in a.METRICS:
        typical=typical.loc[typical[metric].between(*eligible[metric].quantile([.25,.75]))]
    typical=typical.sample(n=min(100,len(typical)),random_state=42)
    changes={
        "low download":{"avg_d_mbps":.03},"low upload":{"avg_u_mbps":.03},
        "high latency":{"avg_lat_ms":8},"combined adverse":{"avg_d_mbps":.05,"avg_u_mbps":.05,"avg_lat_ms":6},
        "unusually favourable":{"avg_d_mbps":8,"avg_u_mbps":8,"avg_lat_ms":.1},
        "density only":{a.DENSITY:.001},
    }
    for name,(model,scores,fit,scoring) in models.items():
        flagged=top[name]
        sample=eligible.loc[flagged]
        adverse=flagged[direction.loc[flagged].direction.eq("Adverse")]
        other=top[name].difference(top["Raw"]) if name!="Raw" else top[name].difference(
            top["Selected log1p"].union(top["All log1p"]))
        other_top=[values for label,values in top.items() if label!=name]
        unique=top[name].difference(other_top[0].union(other_top[1]))
        context_ids=flagged.intersection(contextual.index)
        flags=direction.loc[flagged].direction.value_counts()
        summaries.append({"transform":name,**a.coverage(sample),"absolute_adverse":len(adverse),
            "contextual_adverse":int(contextual.loc[context_ids].direction.eq("Adverse").sum()),
            "context_evaluable_flags":len(context_ids),
            "sparse_flags":int(sample.eligible_neighbours_3km.le(5).sum()),
            "sparse_adverse":int(eligible.loc[adverse].eligible_neighbours_3km.le(5).sum()),
            "density_below_500_flags":int(sample[a.DENSITY].lt(500).sum()),
            "flagged_with_latency_above_p99":int(sample.avg_lat_ms.gt(eligible.avg_lat_ms.quantile(.99)).sum()),
            "flagged_with_either_speed_above_p99":int(sample[a.METRICS[:2]].gt(
                eligible[a.METRICS[:2]].quantile(.99)).any(axis=1).sum()),
            "transform_only_adverse":len(unique.intersection(adverse)),
            **{f"absolute_{label.lower().replace(' ','_')}":int(flags.get(label,0)) for label in a.TYPES},
            **{f"median_adverse_{col}":eligible.loc[adverse,col].median() for col in a.METRICS},
            **{f"adverse_{label.lower()}":int(eligible.loc[adverse].observation_reliability.eq(label).sum())
               for label in a.db.ELIGIBLE},
            **{f"flagged_{label.lower()}":int(sample.observation_reliability.eq(label).sum())
               for label in a.db.ELIGIBLE},
            "fit_seconds":fit,"score_seconds":scoring})
        counts=direction.loc[adverse,"adverse_metric_names"].value_counts()
        for count in range(1,len(a.METRICS)+1):
            for cols in combinations(a.METRICS,count):
                combo=" | ".join(cols)
                statistics.append({"transform":name,"adverse_metric_combination":combo,"parents":int(counts.get(combo,0))})
        eligible_cases=unique if len(unique) else other
        for criterion,ids in [("Any direction",eligible_cases),("Adverse",eligible_cases.intersection(adverse))]:
            for key in scores.loc[ids].nlargest(8).index:
                row=eligible.loc[key]
                cases.append({"transform":name,"selection":criterion,"quadkey":key[0],"quarter":key[1],
                    "district":row.district_name,"anomaly_percentile":100*scores.rank(pct=True).loc[key],
                    "absolute_direction":direction.loc[key,"direction"],
                    "adverse_metrics":direction.loc[key,"adverse_metric_names"],
                    **{column:row[column] for column in [*a.METRICS,a.DENSITY,"tests","observation_reliability"]}})
        original=a.predict(model,transformed(typical,name)).anomaly_score
        for label,adjust in changes.items():
            altered=typical.copy()
            for column,factor in adjust.items():
                altered[column]*=factor
            delta=a.predict(model,transformed(altered,name)).anomaly_score-original
            perturbation.append({"transform":name,"case":label,"parents":len(delta),
                "score_change_median":delta.median(),"increased_pct":100*delta.gt(0).mean(),
                "unchanged":bool(np.allclose(delta,0,rtol=0,atol=TOL))})
    compare=[a.compare_scores(f"{x} vs {y}",models[x][1],models[y][1]) for x,y in combinations(models,2)]
    return models,{"transform_summary":pd.DataFrame(summaries),"transform_rank_agreement":pd.DataFrame(compare),
        "transform_adverse_metric_combinations":pd.DataFrame(statistics),"transform_exclusive_cases":pd.DataFrame(cases),
        "transform_synthetic_responses":pd.DataFrame(perturbation)}

def tree_stability(eligible,absolute,baseline_tree):
    """Separate fit and score time and compare all six seed pairs per tree count."""
    inputs=eligible[a.METRICS]
    adverse=a.directional(absolute).direction.eq("Adverse")
    rows,pairs=[],[]
    for trees in (100,300,500,1000):
        scores={}
        for seed in a.SEEDS:
            if (trees,seed)==(300,42) and baseline_tree is not None:
                _,value,fit_time,score_time=baseline_tree
            else:
                _,value,fit_time,score_time=timed_fit(inputs,trees,seed)
            scores[seed]=value
            rows.append({"trees":trees,"seed":seed,"fit_seconds":fit_time,"scoring_seconds":score_time})
        for x,y in combinations(scores,2):
            overlap=a.compare_scores(f"{x} vs {y}",scores[x],scores[y])
            left=a.top_index(scores[x],5); right=a.top_index(scores[y],5)
            left=left[adverse.loc[left]]; right=right[adverse.loc[right]]
            pairs.append({"trees":trees,"seed_a":x,"seed_b":y,**overlap,
                "adverse_top_5_jaccard":len(left.intersection(right))/len(left.union(right))})
    performance=pd.DataFrame(rows)
    pair_table=pd.DataFrame(pairs)
    summaries=pair_table.groupby("trees")[["spearman","top_5_jaccard","adverse_top_5_jaccard"]].agg(
        ["mean","min","max","std"]
    )
    summaries.columns=["_".join(col) for col in summaries.columns]
    time=performance.groupby("trees")[["fit_seconds","scoring_seconds"]].mean().add_suffix("_mean")
    return {"tree_seed_fit_times":performance,"tree_seed_pairwise":pair_table,
            "tree_seed_summary":summaries.join(time).reset_index(),
            "existing_max_samples_and_features":pd.read_csv(a.OUTPUT/"if_parameter_evaluation.csv")}


def compare_common(complete,expected,absolute,residual,bundle,audit):
    models={}
    for variant in ("IF-A","IF-B","IF-C"):
        scale=bundle["contextual_residual_iqr"] if variant=="IF-C" else None
        inputs,_=a.matrix(complete,variant,"raw",expected,residual_scale=scale)
        model=a.fit_forest(inputs).model if variant=="IF-A" else bundle["models"][variant]
        models[variant]=a.predict(model,inputs).anomaly_score
    definitions={"Absolute":a.directional(absolute.loc[complete.index]),
                 "Contextual":a.directional(residual)}
    rows,pairs,intersections=[],[],[]
    for definition, direction in definitions.items():
        for rate in a.RATES:
            selected={name:a.top_index(score,rate) for name,score in models.items()}
            adverse={name:ids[direction.loc[ids].direction.eq("Adverse")] for name,ids in selected.items()}
            for name,ids in selected.items():
                frame=complete.loc[ids]
                adv=complete.loc[adverse[name]]
                others=set.union(*(set(values) for key,values in adverse.items() if key!=name))
                rows.append({"definition":definition,"budget_pct":rate,"variant":name,**a.coverage(frame),
                    "adverse_parents":len(adv),"model_specific_adverse":len(set(adv.index)-others),
                    "shared_adverse":len(set(adv.index)&others),
                    "adverse_area_km2":adv.pakistan_area_km2.sum(),"adverse_population":adv.population.sum(min_count=1),
                    "sparse_adverse":int(adv.eligible_neighbours_3km.le(5).sum()),
                    "sparse_flagged":int(frame.eligible_neighbours_3km.le(5).sum()),
                    "median_density_adverse":adv.population_density.median(),
                    **{f"adverse_{label.lower()}":int(adv.observation_reliability.eq(label).sum())
                       for label in a.db.ELIGIBLE},
                    **{f"flagged_{label.lower()}":int(frame.observation_reliability.eq(label).sum())
                       for label in a.db.ELIGIBLE},
                    **{f"adverse_density_{label}":int(adv.density_band.eq(label).sum())
                       for label in [*a.density_band(complete.population_density).cat.categories]},
                    **{f"flagged_density_{label}":int(frame.density_band.eq(label).sum())
                       for label in [*a.density_band(complete.population_density).cat.categories]},
                })
            for first,second in combinations(models,2):
                left,right=adverse[first],adverse[second]
                pairs.append({"definition":definition,"budget_pct":rate,"pair":f"{first} vs {second}",
                    "flagged_jaccard":len(selected[first].intersection(selected[second]))/
                    len(selected[first].union(selected[second])),
                    "adverse_jaccard":len(left.intersection(right))/len(left.union(right)),
                    "shared_adverse":len(left.intersection(right)),
                    "score_rank_spearman":models[first].corr(models[second],method="spearman")})
            universe=complete.index
            flags=pd.DataFrame({name:universe.isin(ids) for name,ids in adverse.items()},index=universe)
            for mask,count in flags.value_counts().items():
                if any(mask):
                    intersections.append({"definition":definition,"budget_pct":rate,
                        "intersection":" + ".join(name for name,present in zip(flags,mask) if present),
                        "adverse_parents":int(count)})
    summary=pd.DataFrame(rows)
    ok=summary.parents.eq(np.ceil(len(complete)*summary.budget_pct/100)).all()
    audit.check("fair_comparison_budget","All models share a complete-case denominator and each budget",
                "14,660 rows; each budget uses ceil",f"{len(complete)} rows; budget consistent={ok}",
                len(complete)==14660 and ok)
    return {"fair_model_comparison":summary,"fair_pairwise_overlap":pd.DataFrame(pairs),
            "fair_adverse_intersections":pd.DataFrame(intersections)}


def model_readback(eligible,complete,scored,expected,bundle,audit):
    exact={
        "IF-A":a.METRICS,"IF-B":a.METRICS+["log_population_density"],"IF-C":a.RESIDUALS,
    }
    score_checks={}
    for name,columns in exact.items():
        population=eligible if name=="IF-A" else complete
        scale=bundle["contextual_residual_iqr"] if name=="IF-C" else None
        features,_=a.matrix(population,name,"raw",expected,residual_scale=scale)
        loaded=bundle["models"][name]
        prefix=name.lower().replace("-","")+"_"
        output=scored.loc[population.index]
        replay=a.predict(loaded,features)
        max_diff=max(float(np.max(np.abs(replay[col]-output[prefix+col]))) for col in replay)
        exact_cols=list(features)==columns==list(loaded.feature_names_in_)
        finite=np.isfinite(features.to_numpy()).all()
        correct_config=all(loaded.get_params()[key]==value for key,value in a.CONFIG.items())
        audit.check("features_"+name, f"{name} saved feature set and parameters","exact allowlist and baseline parameters",
                    f"{list(features)}; finite={finite}; parameters match={correct_config}",
                    exact_cols and finite and correct_config)
        audit.check("score_"+name,f"{name} saved estimator reproduces scores and sign",f"absolute tolerance {TOL:.0e}",
                    f"maximum difference {max_diff:.3g}",max_diff<=TOL and
                    np.allclose(output[prefix+"anomaly_score"],-output[prefix+"score_samples"],rtol=0,atol=TOL))
        score=replay.anomaly_score
        expected_pct=score.rank(method="average",pct=True)*100
        match=np.allclose(expected_pct,output[prefix+"percentile"],rtol=0,atol=TOL)
        rows=[]
        for rate in a.RATES:
            flagged=output[prefix+f"top_{rate:g}_flag"].to_numpy(dtype=bool)
            selected=a.top_index(score,rate)
            same=np.array_equal(flagged,output.index.isin(selected))
            rows.append({"variant":name,"budget_pct":rate,"denominator":len(output),"expected":int(np.ceil(len(output)*rate/100)),
                         "flagged":int(flagged.sum()),"same_ranked_ids":bool(same)})
            match &= same and flagged.sum()==int(np.ceil(len(output)*rate/100))
        audit.check("ranking_"+name,f"{name} percentile and budget replay","average ranks; ceil rates; canonical ties",
                    f"{len(output)} scored; 5 budgets match={match}",match)
        score_checks[name]=pd.DataFrame(rows)
    return pd.concat(score_checks.values(),ignore_index=True)


def missing_population(scored,children,audit):
    import rasterio
    from .spatial_integration import extract_population

    missing=scored.loc[scored.meets_modelling_threshold & scored.population_density.isna()]
    expected={"12312100332313","12312102110030"}
    subset=children.loc[children.adaptive_key.isin(missing.quadkey)].copy()
    raster_path=a.db.DATA/"pak_pop_2025_CN_100m_R2024B_v1.tif"
    with rasterio.Env(GDAL_CACHEMAX=64*1024**2),rasterio.open(raster_path) as raster:
        fresh,coverage=extract_population(subset.geometry.reset_index(drop=True),raster)
        inside_raster=shapely.covers(shapely.box(*raster.bounds),subset.to_crs(raster.crs).geometry.array)
    subset["recomputed_population"]=fresh
    subset["recomputed_valid_area_fraction"]=coverage
    subset["footprint_inside_raster_bounds"]=inside_raster
    confirmed=set(missing.quadkey)==expected and len(subset)==5 and np.isnan(fresh).all() and (
        coverage==0).all() and inside_raster.all() and subset.pakistan_area_km2.gt(0).all()
    retained=missing.ifa_anomaly_score.notna().all() and missing.ifb_anomaly_score.isna().all() and (
        missing.ifc_anomaly_score.isna().all())
    audit.check("missing_population_origin","Direct WorldPop extraction on original measured footprints",
                "valid clipped footprints inside raster bounds with no valid population pixels",
                f"{len(missing)} parents; {len(subset)} children; {int(np.isfinite(fresh).sum())} estimates",
                confirmed,"Missing values arise from NoData over the clipped measured footprints.")
    audit.check("missing_model_eligibility","Missing-density model inclusion","IF-A scored; B/C unscored",
                f"{missing.ifa_anomaly_score.notna().sum()} A; {missing.ifb_anomaly_score.notna().sum()} B; "
                f"{missing.ifc_anomaly_score.notna().sum()} C",retained)
    audit.warn("missing_density_chart","Interpret the missing-density anomaly rate",
               f"{missing.anomaly_flag.sum()} flagged out of {len(missing)}",
               "The 100% bar describes two Kasur parents, so it provides no population-density trend.")
    parent_cols=a.db.KEYS+["district_name","population","population_density","pakistan_area_km2",
                   "ifa_anomaly_score","ifb_anomaly_score","ifc_anomaly_score","anomaly_type",*a.METRICS]
    child_cols=a.db.CHILD_KEYS+["adaptive_key","population","population_valid_area_fraction",
        "pakistan_area_km2","recomputed_population","recomputed_valid_area_fraction","footprint_inside_raster_bounds"]
    return {"missing_population_parents":missing[parent_cols].reset_index(drop=True),
            "missing_population_child_raster":subset[child_cols].reset_index(drop=True)}

def audit_spatial(scored,children,mapped,audit):
    """Replay D/E membership from authoritative child outputs and conserve totals."""
    ids=a.db.CHILD_KEYS
    prior=children.set_index(ids).sort_index()
    saved=mapped.set_index(ids).sort_index()
    unique=saved.index.is_unique and saved.index.equals(prior.index)
    audit.check("spatial_child_keys","Saved child IDs match disjoint original sample","57,105 unique keys",
                f"{len(saved):,}, unique={unique}",unique and len(saved)==57105)
    tiers=np.select([prior.d_member&prior.e_member,prior.d_member,prior.e_member],
                    ["D and E","D only","E only"],default="Neither")
    ok=(np.array_equal(tiers,saved.spatial_evidence) and prior.d_hotspot_id.equals(saved.d_hotspot_id)
        and prior.e_hotspot_id.equals(saved.e_hotspot_id))
    audit.check("spatial_partition","D/E statuses reconstructed from source IDs","exactly one of four per child",
                saved.spatial_evidence.value_counts().to_dict(),ok)
    lineage=saved.join(scored[["adverse_anomaly","ifa_percentile","network_profile"]].rename(
        columns=lambda name:"parent_"+name),on=["adaptive_key","quarter"],validate="many_to_one")
    eligible=lineage.loc[lineage.parent_network_profile.notna()]
    audit.check("child_inheritance","Child assignments are inherited from the actual parent", "same label, percentile, parent key",
                len(eligible),np.array_equal(eligible.adverse_anomaly,eligible.parent_adverse_anomaly)
                and np.allclose(eligible.ifa_percentile,eligible.parent_ifa_percentile)
                and prior.adaptive_key.equals(saved.adaptive_key)
                and len(eligible)==39044)
    flags=eligible.loc[eligible.adverse_anomaly]
    counts=flags.groupby("spatial_evidence").agg(
        adverse_children=("tests","size"),adverse_area_km2=("pakistan_area_km2","sum"),
        known_population=("population",lambda x:x.sum(min_count=1)),
        population_known_children=("population","count"),distinct_parents=("adaptive_key","nunique"),
    )
    baseline={"D and E":(299,82.039),"D only":(73,19.774),"E only":(239,64.386),"Neither":(254,68.786)}
    match=all(counts.loc[key,"adverse_children"]==n and np.isclose(
        counts.loc[key,"adverse_area_km2"],area,atol=.0005,rtol=0) for key,(n,area) in baseline.items())
    audit.check("spatial_adverse_baseline","Adverse categories reproduce the published children and area",
                baseline,counts[["adverse_children","adverse_area_km2"]].round(3).to_dict(),match)
    adverse=scored.loc[scored.adverse_anomaly]
    area_ok=np.isclose(adverse.pakistan_area_km2.sum(),flags.pakistan_area_km2.sum())
    pop_ok=np.isclose(adverse.population.sum(),flags.population.sum()) and round(flags.population.sum())==1063990
    tests_ok=adverse.tests.sum()==flags.tests.sum()
    audit.check("adverse_footprint_conservation","Adverse parent and original-child area, population and tests conserve",
                "865 children, 234.985 km², 1,063,990 known residents rounded; same tests",
                f"{len(flags)} children, {flags.pakistan_area_km2.sum():.3f} km², {flags.population.sum():.0f} residents",
                area_ok and pop_ok and tests_ok and len(flags)==865)
    fractions=saved.groupby(["adaptive_key","quarter"])[["d_member","e_member","either_member"]].mean().rename_axis(a.db.KEYS)
    stored=scored[[col+"_child_fraction" for col in fractions]].copy()
    stored.columns=fractions.columns
    np.testing.assert_allclose(stored.loc[fractions.index],fractions,rtol=0,atol=TOL)
    rows,distribution=[],[]
    subsets={
        "Completely isolated":adverse.either_member_child_fraction.eq(0),
        "Partial union overlap":adverse.either_member_child_fraction.between(0,1,inclusive="neither"),
        "Full union overlap":adverse.either_member_child_fraction.eq(1),
        "Outside D and within E":adverse.d_member_child_fraction.eq(0)&adverse.e_member_child_fraction.gt(0),
        "Outside E and within D":adverse.e_member_child_fraction.eq(0)&adverse.d_member_child_fraction.gt(0),
    }
    for name,mask in subsets.items():
        group=adverse.loc[mask]
        rows.append({"parent_spatial_category":name,**a.coverage(group),
                     "known_population_parents":int(group.population.notna().sum()),
                     **{label:int(group.observation_reliability.eq(label).sum()) for label in a.db.ELIGIBLE}})
        for field in ("district_name","observation_reliability"):
            for value,count in group[field].value_counts(dropna=False).items():
                distribution.append({"category":name,"stratum_type":field,"stratum":str(value),"distinct_parents":count})
    first=sum(int(subsets[key].sum()) for key in list(subsets)[:3])
    isolated=int(subsets["Completely isolated"].sum())
    explicit=int((adverse.d_member_child_fraction.eq(0)&adverse.e_member_child_fraction.eq(0)).sum())
    audit.check("parent_overlap_partitions","Parent union fractions and complete isolation computed from distinct children",
                "86 completely isolated; exhaustive isolated/partial/full partition",
                f"{isolated} isolated and {first} parents covered",
                first==len(adverse) and isolated==explicit==86)
    return {"spatial_child_replay":counts.reset_index(),"adverse_parent_spatial_overlap":pd.DataFrame(rows),
            "adverse_parent_overlap_distribution":pd.DataFrame(distribution)}


def reliability_and_representation(scored,bundle,audit):
    eligible=scored.loc[scored.meets_modelling_threshold]
    moderate=eligible.loc[eligible.observation_reliability.isin(["Moderate","Higher"])]
    primary=eligible.ifa_anomaly_score
    fixed=a.predict(bundle["models"]["IF-A"],moderate[a.METRICS]).anomaly_score
    fresh=a.fit_forest(moderate[a.METRICS]).scores.anomaly_score
    direction=eligible.ifa_direction
    variants=[
        ("Low+ full",eligible,primary,a.top_index(primary,5)),
        ("Moderate+ original shortlist",moderate,fixed,moderate.index[moderate.anomaly_flag]),
        ("Moderate+ fixed model",moderate,fixed,a.top_index(fixed,5)),
        ("Moderate+ refit",moderate,fresh,a.top_index(fresh,5)),
    ]
    rows=[]
    for name,universe,values,selected in variants:
        flagged=universe.loc[selected]
        adverse=flagged.loc[direction.loc[selected].eq("Adverse")]
        rows.append({"scenario":name,"eligible_parents":len(universe),"flagged_parents":len(selected),
            "adverse_parents":len(adverse),"area_km2":flagged.pakistan_area_km2.sum(),
            "estimated_residents":flagged.population.sum(min_count=1),
            "adverse_area_km2":adverse.pakistan_area_km2.sum(),
            "adverse_estimated_residents":adverse.population.sum(min_count=1),
            "sparse_adverse":int(adverse.eligible_neighbours_3km.le(5).sum()),
            "rank_spearman_vs_saved_low_on_shared":values.corr(primary.loc[values.index],method="spearman")})
    sensitivity=pd.DataFrame(rows)
    published=pd.read_csv(a.OUTPUT/"if_reliability_sensitivity.csv").set_index("scenario")
    valid=sensitivity.loc[~sensitivity.scenario.eq("Moderate+ original shortlist")].set_index("scenario")
    equal=(valid.eligible_parents.equals(published.eligible_parents) and
           valid.flagged_parents.equals(published.parents) and valid.adverse_parents.equals(published.adverse_parents)
           and np.allclose(valid.area_km2,published.measured_area_km2)
           and np.allclose(valid.estimated_residents,published.estimated_residents))
    audit.check("reliability_replayed","Low+ and Moderate+ published sensitivity results reproduced",
                "14,662 and 9,396; original-score rerank is 470 flags; identical coverage",
                valid[["eligible_parents","flagged_parents","adverse_parents"]].to_dict(),equal and
                np.allclose(fixed,moderate.ifa_anomaly_score,rtol=0,atol=TOL))
    spread=a.strata_summary(eligible)
    published_strata=pd.read_csv(a.OUTPUT/"if_sampling_representation.csv",dtype={"stratum":str},
                                 keep_default_na=False,na_values=[""])
    subset=["density_band","sampling_neighbourhood","zoom_level","observation_reliability","province","district_name"]
    cross=spread.loc[spread.stratum_type.isin(subset)].reset_index(drop=True)
    previous=published_strata.loc[published_strata.stratum_type.isin(subset)].reset_index(drop=True)
    pd.testing.assert_frame_equal(cross,previous,check_dtype=False)
    grouped=cross.groupby("stratum_type")[["eligible_parents","flagged_parents","adverse_parents"]].sum()
    ok=grouped.eq([len(eligible),int(eligible.anomaly_flag.sum()),int(eligible.adverse_anomaly.sum())]).all().all()
    audit.check("representation_denominators","Six sampling strata reconcile to primary totals",
                "14,662 eligible, 734 flagged, 291 adverse in each partition",grouped.to_dict(),ok)
    joint=eligible.assign(neighbourhood=np.where(eligible.eligible_neighbours_3km.le(5),"Sparse","Denser")).groupby(
        ["observation_reliability","zoom_level","neighbourhood"],observed=True
    ).agg(eligible_parents=("adverse_anomaly","size"),adverse_parents=("adverse_anomaly","sum")).reset_index()
    joint["adverse_rate_pct"]=100*joint.adverse_parents/joint.eligible_parents
    joint["small_denominator"]=joint.eligible_parents.lt(30)
    pivot=joint.pivot(index=["observation_reliability","zoom_level"],columns="neighbourhood",
                     values=["eligible_parents","adverse_parents","adverse_rate_pct"])
    pivot.columns=["_".join(col) for col in pivot.columns]
    pivot["sparse_minus_denser_pp"]=pivot.adverse_rate_pct_Sparse-pivot.adverse_rate_pct_Denser
    pivot["both_at_least_30"]=pivot.eligible_parents_Sparse.ge(30)&pivot.eligible_parents_Denser.ge(30)
    reliability=cross.loc[cross.stratum_type.eq("observation_reliability")].copy()
    reliability["share_of_eligible_pct"]=100*reliability.eligible_parents/len(eligible)
    reliability["share_of_adverse_pct"]=100*reliability.adverse_parents/eligible.adverse_anomaly.sum()
    return {"reliability_scenarios":sensitivity,
            "reliability_rank_overlap":pd.DataFrame([a.compare_scores("Moderate+ fixed rank vs refit",fixed,fresh)]),
            "representation_replayed":cross,"reliability_composition":reliability,
            "sparse_joint_strata":joint,"sparse_joint_comparisons":pivot.reset_index()}


def verify_hotspots(scored,mapped,audit):
    full=a.spatial_summaries(scored,mapped,scored.loc[scored.meets_modelling_threshold])
    replay=full["hotspot_anomaly_summary"]
    baseline=pd.read_csv(a.OUTPUT/"if_hotspot_anomaly_summary.csv")
    pd.testing.assert_frame_equal(replay,baseline,check_dtype=False)
    pick=replay.loc[replay.hotspot_id.isin(["D-002","D-011","D-185"])].copy()
    d=pick.set_index("hotspot_id").loc["D-002"]
    actual=(int(d.distinct_parents),int(d.adverse_parents),round(d.adverse_pct,2),
            round(d.median_parent_avg_lat_ms,2),round(d.parent_concentration_ratio,2))
    audit.check("hotspot_replay","Distinct-parent hotspot statistics verified for D and E",
                "213 D, 146 E, D-002: 7/6, 85.71%, 144.67 ms, 2.24×",
                f"{replay.groupby('method').size().to_dict()}; D-002 {actual}",
                actual==(7,6,85.71,144.67,2.24) and len(replay)==359)
    replay["small_parent_denominator"]=replay.distinct_parents.lt(20)
    pick["small_parent_denominator"]=pick.distinct_parents.lt(20)
    return {"hotspot_statistics_replayed":replay,"hotspot_cases":pick}


def audit_cases(scored,children,bundle,absolute,audit):
    from sklearn.metrics.pairwise import haversine_distances

    prior=pd.read_csv(a.OUTPUT/"if_isolated_adverse_candidates.csv",dtype={"quadkey":str}).head(6)
    assert prior.district_name.tolist()==CASES
    indices=pd.MultiIndex.from_frame(prior[a.db.KEYS])
    selected=scored.loc[indices]
    ids=selected.quadkey.to_list()
    raw=gpd.read_parquet(a.db.DATA/"ookla_pakistan.parquet").rename(columns={"quadkey":"source_quadkey"})
    original=children.loc[children.adaptive_key.isin(ids)].merge(raw[a.db.CHILD_KEYS+["tests",*a.METRICS]],
        on=a.db.CHILD_KEYS,validate="one_to_one",suffixes=("","_raw"))
    for metric in ["tests",*a.METRICS]:
        np.testing.assert_allclose(original[metric],original[metric+"_raw"],rtol=0,atol=TOL)
    d=children.loc[children.d_member]
    d_rad=a.db.coordinates(d)
    threshold=scored.loc[scored.anomaly_flag,"ifa_anomaly_score"].min()
    cases, child_tables=[],[]
    for key,row in selected.iterrows():
        group=original.loc[original.adaptive_key.eq(key[0]) & original.quarter.eq(key[1])].copy()
        near=haversine_distances(a.db.coordinates(group),d_rad).min()*a.db.EARTH_RADIUS_KM
        weighted=np.average(group[a.METRICS],weights=group.tests,axis=0)
        assert np.allclose(weighted,row[a.METRICS].to_numpy(dtype=float),rtol=0,atol=TOL)
        assert group.tests.sum()==row.tests and len(group)==row.measured_child_tiles
        values=group[a.METRICS]*a.DIRECTION
        rules=a.directional(values,reference=absolute)
        child_table=group[a.db.CHILD_KEYS+["adaptive_key","tests","devices",*a.METRICS]].join(
            rules[["direction","adverse_metric_names"]].add_prefix("descriptive_child_"))
        child_table["test_weight"]=child_table.tests/row.tests
        child_table["leave_one_out_score"]=np.nan
        child_table["leave_one_out_crosses_reporting_cutoff"]=False
        if len(group)>1:
            leave=(weighted*row.tests
                   - group[a.METRICS].to_numpy()*group.tests.to_numpy()[:,None])
            leave/= (row.tests-group.tests.to_numpy())[:,None]
            altered=a.predict(bundle["models"]["IF-A"],pd.DataFrame(leave,columns=a.METRICS)).anomaly_score
            child_table["leave_one_out_score"]=altered.to_numpy()
            child_table["leave_one_out_crosses_reporting_cutoff"]=altered.to_numpy()<threshold
        child_tables.append(child_table)
        cases.append({**row[a.db.KEYS+["district_name","province","ifa_anomaly_score","ifa_percentile",
                "anomaly_type","ifa_adverse_metric_names","tests","devices_lower_bound","devices_upper_bound",
                "observation_reliability","population","pakistan_area_km2","eligible_neighbours_3km",
                "d_member_child_fraction","e_member_child_fraction","nearest_d_child_km",*a.METRICS]].to_dict(),
            "replayed_nearest_d_child_km":near,"original_children":len(group),
            "child_descriptive_adverse_count":int(rules.direction.eq("Adverse").sum()),
            "largest_child_test_share":float(child_table.test_weight.max()),
            "leave_one_out_below_reporting_score":int(child_table.leave_one_out_crosses_reporting_cutoff.sum()),
            "leave_one_out_definition":"Drop one measured child, recompute weighted parent means, score with unchanged model",
        })
    table=pd.DataFrame(cases)
    ok=(np.allclose(table.nearest_d_child_km,table.replayed_nearest_d_child_km,rtol=0,atol=1e-8)
        and table.anomaly_type.eq("Adverse").all()
        and table[["d_member_child_fraction","e_member_child_fraction"]].eq(0).all().all())
    audit.check("isolated_case_sources_and_distances","All six case studies reproduced from source children",
                "exact weighted metrics; Haversine distances within 1e-8 km; no D/E overlap",
                f"{len(table)} parents, {sum(len(frame) for frame in child_tables)} source children",ok)
    return {"isolated_case_audit":table,"isolated_case_original_children":pd.concat(child_tables,ignore_index=True)}

def synthetic_suite(audit):
    """Record explicit expected outcomes for deterministic and empirical cases."""
    rng=np.random.default_rng(42)
    base=pd.DataFrame({"avg_d_mbps":rng.normal(30,3,500),"avg_u_mbps":rng.normal(13,2,500),
                       "avg_lat_ms":rng.normal(30,3,500),"population_density":rng.uniform(500,2000,500)})
    base.index=[f"{i:04d}" for i in range(len(base))]
    ordinary=base.median().to_frame().T
    model=a.fit_forest(base[a.METRICS],n_estimators=100,n_jobs=1).model
    before=a.predict(model,ordinary[a.METRICS]).anomaly_score.iloc[0]
    rule=base[a.METRICS]*a.DIRECTION
    first=len(audit.rows)
    for slug,changes,label in [
        ("low_download",{"avg_d_mbps":.1},"Adverse"),("low_upload",{"avg_u_mbps":.1},"Adverse"),
        ("high_latency",{"avg_lat_ms":500},"Adverse"),
        ("combined",{"avg_d_mbps":.1,"avg_u_mbps":.1,"avg_lat_ms":500},"Adverse"),
        ("favourable",{"avg_d_mbps":120,"avg_u_mbps":80,"avg_lat_ms":1},"Favourable"),
    ]:
        altered=ordinary.assign(**changes)
        direction=a.directional(altered[a.METRICS]*a.DIRECTION,reference=rule).direction.iloc[0]
        delta=a.predict(model,altered[a.METRICS]).anomaly_score.iloc[0]-before
        audit.check("synthetic_"+slug,"Controlled perturbation of a typical observation",
                    f"{label}, score rises in this example",f"{direction}, delta {delta:+.5f}",
                    direction==label and delta>0,"Empirical case, not a monotonicity guarantee.")
    density=ordinary.assign(population_density=10**7)
    density_score=a.predict(model,density[a.METRICS]).anomaly_score.iloc[0]
    audit.check("synthetic_density","Density-only perturbation","IF-A unchanged",
                f"delta={density_score-before:.6f}",np.isclose(density_score,before,rtol=0,atol=TOL))
    missing=ordinary.assign(population_density=np.nan)
    keep_a=a.finite_rows(missing,a.METRICS).iloc[0]
    keep_b=a.finite_rows(missing,[*a.METRICS,a.DENSITY]).iloc[0]
    audit.check("synthetic_missing_density","Missing context eligibility","IF-A yes, IF-B/C no",
                f"A={keep_a}, contextual={keep_b}",bool(keep_a) and not bool(keep_b))
    limits=rule.quantile([.1,.5,.9])
    columns=rule.columns
    boundary=pd.DataFrame([limits.loc[.5]]*4).reset_index(drop=True)
    boundary.loc[0,columns[0]]=limits.loc[.9,columns[0]]
    boundary.loc[1,columns[0]]=limits.loc[.1,columns[0]]
    boundary.loc[2,columns[0]]=limits.loc[.9,columns[0]]
    boundary.loc[2,columns[1]]=limits.loc[.1,columns[1]]
    observed=a.directional(boundary,reference=rule).direction.tolist()
    expected=["Adverse","Favourable","Mixed","Ambiguous or context-dominated"]
    zeros=pd.DataFrame(np.zeros((4,3)),columns=a.RESIDUALS)
    zero_type=a.directional(zeros).direction.eq("Ambiguous or context-dominated").all()
    audit.check("synthetic_direction_boundaries","Inclusive thresholds and mixed precedence; zero residual has no sign",
                expected,observed,observed==expected and zero_type)
    identical=pd.concat([ordinary[a.METRICS]]*20,ignore_index=True)
    scores=a.predict(model,identical).anomaly_score
    audit.check("synthetic_identical_vectors","Identical inputs scored by the same forest","one unique score",
                scores.nunique(),scores.nunique()==1)
    tied=pd.Series([.6,.6,.6],index=["b","c","a"])
    chosen=list(a.top_index(tied,1))
    audit.check("synthetic_deterministic_ties","Equal scores at budget boundary","canonical ID a",chosen,
                chosen==["a"] and list(a.top_index(tied[::-1],1))==["a"])
    sorted_input=base.iloc[::-1].sort_index()[a.METRICS]
    first_score=a.predict(model,base[a.METRICS]).anomaly_score
    rerun=a.fit_forest(sorted_input,n_estimators=100,n_jobs=1).scores.anomaly_score
    audit.check("synthetic_row_order","Reordered input then canonical sorting","same scores within tolerance",
                float(np.max(np.abs(first_score-rerun))),np.allclose(first_score,rerun,rtol=0,atol=TOL))
    dup=pd.DataFrame({"key":["x","x"],"label":[0,1]})
    rejected=False
    try:
        pd.DataFrame({"key":["x"]}).merge(dup,on="key",validate="one_to_one")
    except pd.errors.MergeError:
        rejected=True
    audit.check("synthetic_duplicate_mapping","Ambiguous child mapping","duplicate rejected",rejected,rejected)
    return pd.DataFrame(audit.rows[first:])


def export_catalog(scored,mapped,audit):
    """Inventory baseline read-back, score ranges, CRS, keys, and completeness."""
    rows=[]
    for path in sorted(a.OUTPUT.rglob("*")):
        if not path.is_file():
            continue
        item={"path":str(path.relative_to(a.OUTPUT)),"file_bytes":path.stat().st_size,"readable":True}
        if path.suffix==".csv":
            frame=pd.read_csv(path,dtype={"quadkey":str,"source_quadkey":str,"quarter":str},
                              keep_default_na=False,na_values=[""])
            item.update(rows=len(frame),columns=len(frame.columns),missing_cells=int(frame.isna().sum().sum()))
        elif path.suffix==".parquet":
            import pyarrow.parquet as pq
            structure=pq.ParquetFile(path)
            item.update(rows=structure.metadata.num_rows,columns=len(structure.schema_arrow))
        elif path.suffix==".json":
            import json
            item["json_keys"]=len(json.loads(path.read_text(encoding="utf-8")))
        elif path.suffix==".png":
            with path.open("rb") as handle:
                item["readable"]=handle.read(8)==b"\x89PNG\r\n\x1a\n"
        rows.append(item)
    manifest=pd.DataFrame(rows)
    schema=[]
    for kind,frame,keys in [("Parent",scored,a.db.KEYS),("Child",mapped,a.db.CHILD_KEYS)]:
        for name in frame.columns:
            schema.append({"artifact":kind,"column":name,"dtype":str(frame[name].dtype),
                           "missing":int(frame[name].isna().sum())})
        ok=frame.crs.to_epsg()==4326 and frame.geometry.is_valid.all() and not frame.duplicated(keys).any()
        audit.check("export_geo_"+kind,f"{kind} keys, geometries, CRS read-back","unique, valid, EPSG:4326",
                    f"{len(frame)} valid records={ok}",ok)
    subset=scored.loc[scored.meets_modelling_threshold]
    score=subset.ifa_anomaly_score
    ranks=subset.ifa_percentile
    valid=score.between(0,1).all() and ranks.between(0,100).all()
    audit.check("score_ranges","Primary continuous scores and percentiles read back",
                "all 14,662 eligible finite and within range",
                f"{score.notna().sum()} scores, [{score.min():.4f}, {score.max():.4f}]",valid and len(score)==14662)
    audit.check("baseline_export_inventory","All baseline artifacts remain readable","CSV/JSON/Parquet readers and PNG signature",
                f"{len(manifest)} files; {manifest.readable.sum()} readable",manifest.readable.all())
    return {"baseline_export_inventory":manifest,"baseline_export_schema":pd.DataFrame(schema)}
