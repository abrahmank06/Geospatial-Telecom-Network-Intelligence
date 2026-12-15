"""Static figures for the Isolation Forest final audit."""

import matplotlib.pyplot as plt
from matplotlib.patches import Patch
import numpy as np

from . import dbscan_figures as style
from . import isolation_figures as output


def comparisons(tables, folder):
    fig, axes=plt.subplots(2,3,figsize=(15,8),layout="constrained")
    tree=tables["tree_seed_summary"]
    for field,label,color in [("top_5_jaccard","Top 5% flags",style.TEAL),
                              ("adverse_top_5_jaccard","Adverse shortlist",style.HOT)]:
        axes[0,0].plot(tree.trees,tree[f"{field}_mean"],marker="o",label=label,color=color)
        axes[0,0].fill_between(tree.trees,tree[f"{field}_min"],tree[f"{field}_max"],alpha=.12,color=color)
    axes[0,0].set(title="Seed sensitivity by tree count",xlabel="Trees",ylabel="Jaccard")
    axes[0,0].legend(fontsize=8)
    axes[0,1].bar(tree.trees.astype(str),tree.fit_seconds_mean,color=style.TEAL)
    axes[0,1].set(title="Mean fit time",xlabel="Trees",ylabel="Seconds")
    choices=tables["transform_summary"].set_index("transform")
    choices[["absolute_adverse","absolute_favourable","absolute_mixed"]].rename(
        columns={"absolute_adverse":"Adverse","absolute_favourable":"Favourable","absolute_mixed":"Mixed"}
    ).plot.bar(ax=axes[0,2],stacked=True,rot=15,color=[style.HOT,style.TEAL,style.NOISE])
    axes[0,2].set(title="Direction by transformation",xlabel="",ylabel="Parents")
    axes[0,2].legend(fontsize=8)
    overlaps=tables["fair_adverse_intersections"]
    for ax,definition in zip(axes[1,:2],["Absolute","Contextual"]):
        rows=overlaps.loc[overlaps.definition.eq(definition)&overlaps.budget_pct.eq(5)]
        rows=rows.sort_values("adverse_parents")
        ax.barh(rows.intersection,rows.adverse_parents,color=style.TEAL)
        ax.set(title=f"{definition} · exact model intersections",xlabel="Distinct adverse parents")
    sample=tables["sparse_joint_comparisons"]
    okay=sample.loc[sample.both_at_least_30].copy()
    labels=okay.observation_reliability+" · z"+okay.zoom_level.astype(str)
    axes[1,2].barh(labels,okay.sparse_minus_denser_pp,color=np.where(
        okay.sparse_minus_denser_pp>=0,style.HOT,style.TEAL))
    axes[1,2].axvline(0,color="0.4",linewidth=.8)
    axes[1,2].set(title="Matched reliability and zoom strata",xlabel="Sparse minus denser adverse rate (pp)")
    return output.save(fig,folder,"audit_comparisons")


def case_maps(cases,case_children,children,districts,folder):
    fig,axes=plt.subplots(2,3,figsize=(14,9),layout="constrained")
    palette={"Adverse":style.HOT,"Mixed":style.NOISE,"Favourable":style.TEAL,
             "Ambiguous or context-dominated":"#a3a49c"}
    for ax,(_,case) in zip(axes.flat,cases.iterrows()):
        records=case_children.loc[case_children.adaptive_key.eq(case.quadkey)]
        data=children.merge(records[["source_quadkey","quarter","descriptive_child_direction","test_weight"]],
                            on=["source_quadkey","quarter"],validate="one_to_one",how="inner")
        zone=int((data.centroid_lon.mean()+180)//6)+1
        crs=32600+zone
        local=data.to_crs(crs)
        boundary=districts.loc[districts.shapeName.eq(case.district_name)].to_crs(crs)
        if len(boundary):
            boundary.boundary.plot(ax=ax,color="0.6",linewidth=.55)
        for label,color in palette.items():
            group=local.loc[local.descriptive_child_direction.eq(label)]
            if len(group):
                group.plot(ax=ax,color=color,edgecolor="white",linewidth=1,alpha=.9)
        for _,row in local.iterrows():
            center=row.geometry.representative_point()
            ax.annotate(f"{row.test_weight:.0%}",(center.x,center.y),ha="center",va="center",fontsize=8)
        west,south,east,north=local.total_bounds
        padding=max(450,max(east-west,north-south)*.22)
        ax.set(xlim=(west-padding,east+padding),ylim=(south-padding,north+padding))
        x0=west-padding*.75; y0=south-padding*.67
        scale=500 if east-west<1600 else 1000
        ax.plot([x0,x0+scale],[y0,y0],color="0.15",linewidth=2)
        ax.text(x0+scale/2,y0+padding*.05,f"{scale} m",ha="center",va="bottom",fontsize=8)
        ax.set_title(f"{case.district_name} · {case.quadkey}",fontsize=10)
        ax.set_axis_off()
    fig.suptitle("Isolated IF-A case studies · labels show each child's share of parent tests")
    axes[0,0].legend(handles=[Patch(color=color,label=label) for label,color in palette.items()],
                     title="Descriptive child direction",fontsize=7,loc="upper left")
    return output.save(fig,folder,"audit_isolated_cases")
