"""Static plots for the PakConnect Isolation Forest experiment."""

import matplotlib.pyplot as plt
from matplotlib.patches import Patch
import numpy as np
import pandas as pd

from . import dbscan_figures as style
from . import isolation_anomalies as a


def save(fig, folder, name):
    path=folder/f"if_{name}.png"
    fig.savefig(path,dpi=180,facecolor="white")
    plt.close(fig)
    return path


def profile_figures(eligible, complete, expected, predictions, results, folder):
    paths=[]
    fig,axes=plt.subplots(2,3,figsize=(14,8),layout="constrained")
    axes[0,0].hist(eligible.ifa_anomaly_score,bins=45,color=style.TEAL)
    cut=eligible.loc[eligible.anomaly_flag,"ifa_anomaly_score"].min()
    axes[0,0].axvline(cut,color=style.HOT,linestyle="--",label="Top 5% budget")
    axes[0,0].set(title="IF-A score distribution",xlabel="Higher = more unusual",ylabel="Parents")
    axes[0,0].legend(fontsize=8)
    for ax,y,label in [(axes[0,1],"avg_u_mbps","Upload (Mbps)"),(axes[0,2],"avg_lat_ms","Latency (ms)")]:
        points=ax.scatter(eligible.avg_d_mbps,eligible[y],c=eligible.ifa_percentile,s=3,cmap="viridis",vmin=0,vmax=100)
        ax.set(title=f"Download and {label.lower()}",xlabel="Download (Mbps)",ylabel=label,xscale="log")
        if y=="avg_lat_ms": ax.set_yscale("log")
        fig.colorbar(points,ax=ax,label="Anomaly percentile")
    density=np.log1p(complete.population_density)
    order=np.argsort(density)
    for ax,metric,label in zip(axes[1],a.METRICS,["Download (Mbps)","Upload (Mbps)","Latency (ms)"]):
        plot=ax.hexbin(density,complete[metric],gridsize=37,bins="log",mincnt=1,cmap="Blues")
        smooth=pd.DataFrame({"density":density,"expected":expected[metric]}).iloc[order]
        medians=smooth.groupby(pd.cut(smooth.density,40),observed=True).median()
        ax.plot(medians.density,medians.expected,color=style.HOT,label="OOF median reference")
        ax.set(title=label,xlabel="log(1 + population density)",ylabel=label)
    axes[1,0].legend(fontsize=8)
    paths.append(save(fig,folder,"scores_and_context"))

    fig,axes=plt.subplots(2,3,figsize=(14,8),layout="constrained")
    residual=a.directed_residuals(complete,expected)
    for ax,column in zip(axes[0],a.RESIDUALS):
        ax.hist(residual[column],bins=45,color=style.TEAL,log=True)
        ax.axvline(0,color="0.4",linewidth=.8)
        ax.set(title=column.replace("_"," ").title(),xlabel="Positive = adverse",ylabel="Parents")
    threshold=results["threshold_sensitivity"]
    for variant, group in threshold.groupby("variant"):
        axes[1,0].plot(group.budget_pct,group.adverse_pct,marker="o",label=variant)
    axes[1,0].set(title="Adverse share by investigation budget",xlabel="Top percentile budget (%)",ylabel="Adverse (%)")
    axes[1,0].legend(fontsize=8)
    counts=threshold.loc[threshold.budget_pct.eq(5)].set_index("variant")
    columns=[name for name in counts if name.startswith("type_")]
    counts[columns].rename(columns=lambda label:label[5:].replace("_"," ")).plot.bar(
        stacked=True,ax=axes[1,1],rot=0,color=[style.HOT,style.TEAL,style.NOISE,"#868785"])
    axes[1,1].set(title="Direction of the top 5% anomalies",xlabel="",ylabel="Parents")
    axes[1,1].legend(fontsize=7)
    table=results["feature_configurations"].set_index("variant")
    table[["absolute_adverse","contextual_adverse"]].rename(columns={
        "absolute_adverse":"Adverse in absolute terms","contextual_adverse":"Adverse relative to density"
    }).plot.bar(ax=axes[1,2],rot=0,color=[style.HOT,style.TEAL])
    axes[1,2].set(title="Common-population comparison",xlabel="",ylabel="Adverse parents")
    axes[1,2].legend(fontsize=7)
    paths.append(save(fig,folder,"residuals_and_model_comparison"))
    return paths


def sampling_figures(tables,folder):
    fig,axes=plt.subplots(2,3,figsize=(15,8),layout="constrained")
    strata=tables["sampling_representation"]
    for ax,kind,title in [
        (axes[0,0],"density_band","Population-density band"),
        (axes[0,1],"sampling_neighbourhood","Measurement density within 3 km"),
        (axes[0,2],"zoom_level","Adaptive zoom"),
    ]:
        tab=strata.loc[strata.stratum_type.eq(kind)].set_index("stratum")
        tab[["anomaly_rate_pct","adverse_rate_pct"]].rename(columns={
            "anomaly_rate_pct":"Any anomaly","adverse_rate_pct":"Adverse"
        }).plot.bar(ax=ax,rot=20,color=[style.TEAL,style.HOT])
        ax.set(title=title,ylabel="Eligible parents flagged (%)",xlabel="")
        ax.legend(fontsize=7)
    seed=tables["seed_stability"]
    for label,sub in seed.groupby("variant"):
        axes[1,0].plot(sub.seed.astype(str),sub["top_5_jaccard"],marker="o",label=label)
    axes[1,0].set(title="Top-5% overlap with seed 42",xlabel="Random seed",ylabel="Jaccard",ylim=(0,1))
    axes[1,0].legend(fontsize=8)
    tables["kmeans_integration"].set_index("network_profile").plot.bar(
        ax=axes[1,1],stacked=True,rot=8,color=[style.HOT,"#bebfbd",style.TEAL])
    axes[1,1].set(title="K-Means profile and anomaly direction",xlabel="",ylabel="Parents")
    axes[1,1].legend(fontsize=7)
    tables["reliability_sensitivity"].set_index("scenario")[["parents","adverse_parents"]].rename(
        columns={"parents":"Flagged","adverse_parents":"Adverse"}
    ).plot.bar(ax=axes[1,2],rot=18,color=[style.TEAL,style.HOT])
    axes[1,2].set(title="Reliability sensitivity at top 5%",xlabel="",ylabel="Parents")
    axes[1,2].legend(fontsize=7)
    return save(fig,folder,"sampling_and_stability")


def map_figures(children,districts,d_footprints,cases,folder):
    paths=[]
    fig,axes=plt.subplots(2,2,figsize=(13,13),layout="constrained")
    measured=children.loc[children.ifa_percentile.notna()]
    style.base_map(axes[0,0],districts,"IF-A percentile on scored measured footprints")
    measured.plot(ax=axes[0,0],column="ifa_percentile",cmap="viridis",vmin=0,vmax=100,
                  linewidth=0,legend=True,legend_kwds={"label":"Anomaly percentile","shrink":.65})
    adverse=children.loc[children.adverse_anomaly]
    style.base_map(axes[0,1],districts,"Adverse flags and D hotspot footprints")
    d_footprints.plot(ax=axes[0,1],color=style.TEAL,linewidth=0)
    adverse.plot(ax=axes[0,1],color=style.HOT,linewidth=0)
    axes[0,1].legend(handles=[Patch(color=style.TEAL,label="D hotspot footprint"),
                              Patch(color=style.HOT,label="Adverse anomaly footprint")],fontsize=8)
    style.base_map(axes[1,0],districts,"D–E spatial evidence and adverse anomalies")
    palette={"D and E":style.TEAL,"D only":"#486ab3","E only":style.NOISE}
    for label,color in palette.items():
        measured.loc[measured.spatial_evidence.eq(label)].plot(ax=axes[1,0],color=color,linewidth=0)
    adverse.plot(ax=axes[1,0],color=style.HOT,linewidth=0)
    axes[1,0].legend(handles=[Patch(color=color,label=label) for label,color in
                              {**palette,"Adverse footprint":style.HOT}.items()],fontsize=8)
    style.base_map(axes[1,1],districts,"Adverse parents outside both hotspot methods")
    outside=adverse.loc[adverse.outside_both_hotspot_footprints]
    outside.plot(ax=axes[1,1],color=style.HOT,linewidth=0)
    axes[1,1].legend(handles=[Patch(color=style.HOT,label="Isolated adverse footprint")],fontsize=8)
    fig.suptitle("Child polygons inherit parent-level anomaly assessments")
    paths.append(save(fig,folder,"national_anomaly_maps"))

    fig,axes=plt.subplots(1,3,figsize=(14,5),layout="constrained")
    for ax,(_,case) in zip(axes,cases.head(3).iterrows()):
        subset=children.loc[children.adaptive_key.eq(case.quadkey)&children.quarter.eq(case.quarter)]
        style.base_map(ax,districts,f"{case.district_name} · percentile {case.ifa_percentile:.1f}")
        d_footprints.plot(ax=ax,color=style.TEAL,linewidth=0)
        subset.plot(ax=ax,color=style.HOT)
        west,south,east,north=subset.total_bounds
        pad=max(.065,(east-west)*.25,(north-south)*.25)
        ax.set(xlim=(west-pad,east+pad),ylim=(south-pad,north+pad))
    axes[0].legend(handles=[Patch(color=style.TEAL,label="D footprint"),
                            Patch(color=style.HOT,label="Adverse parent’s children")],fontsize=8)
    fig.suptitle("Top isolated adverse case studies")
    paths.append(save(fig,folder,"isolated_case_studies"))
    return paths
