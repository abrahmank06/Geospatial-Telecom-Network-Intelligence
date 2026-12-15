"""Maps and diagnostics for the adaptive-centroid HDBSCAN comparison."""

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from . import dbscan_figures as figs
from .hdbscan_hotspots import DENSITY_LABELS


def grid_figures(grid, output):
    fig, axes = plt.subplots(2,4,figsize=(15,7),layout="constrained")
    for row, method in enumerate(("eom","leaf")):
        subset=grid.loc[grid.method.eq(method)]
        for ax, field, title in zip(axes[row],
            ("sampled_point_dbcv","noise_pct","hotspots","low_density_child_retention_pct"),
            ("Parent DBCV","Parent noise (%)","Hotspots","Low-density child retention (%)")):
            values=subset.pivot(index="min_samples",columns="min_cluster_size",values=field)
            heat=ax.imshow(values,aspect="auto",cmap="viridis")
            for i,j in np.ndindex(values.shape):
                val=values.iat[i,j]
                color="white" if np.isfinite(val) and heat.norm(val)<.55 else "black"
                label=("NA" if not np.isfinite(val) else f"{val:.2f}" if field=="sampled_point_dbcv" else f"{val:.0f}")
                ax.text(j,i,label,ha="center",va="center",fontsize=8,color=color)
            ax.set_xticks(range(len(values.columns)),values.columns)
            ax.set_yticks(range(len(values.index)),values.index)
            ax.set(title=f"{method.upper()} · {title}",xlabel="Minimum cluster size",ylabel="Min. samples")
            fig.colorbar(heat,ax=ax,shrink=.8)
    return figs.save(fig,output,"hdbscan_parameter_grid")


def mapped_footprints(ax, districts, children, labels, title, color=figs.HOT):
    figs.base_map(ax,districts,title)
    clustered=children.loc[labels>=0]
    if len(clustered):
        clustered.plot(ax=ax,color=color,linewidth=0)


def hotspot_maps(districts, children, mapped, comparison, probabilities, footprints, agreement, output):
    paths=[]
    fig,axes=plt.subplots(1,2,figsize=(13,7),layout="constrained")
    figs.base_map(axes[0],districts,"E · measured HDBSCAN hotspot footprints")
    footprints.plot(ax=axes[0],color=figs.HOT,linewidth=0)
    from matplotlib.patches import Patch
    axes[0].legend(handles=[Patch(facecolor=figs.HOT,label="Clustered measured footprint"),
                            Patch(facecolor=figs.BG,label="Outside displayed hotspot footprints")],fontsize=8)
    figs.base_map(axes[1],districts,"E · parent membership probability on measured children")
    children.loc[mapped==-1].plot(ax=axes[1],color=figs.NOISE,linewidth=0)
    children.loc[mapped>=0].assign(probability=probabilities[mapped>=0]).plot(
        ax=axes[1],column="probability",vmin=0,vmax=1,cmap="viridis",linewidth=0,legend=True,
        legend_kwds={"label":"Membership probability","shrink":.7},
    )
    axes[1].legend(handles=[Patch(color=figs.NOISE,label="Lower-profile noise")],fontsize=8)
    paths.append(figs.save(fig,output,"hdbscan_national_hotspots"))

    fig,axes=plt.subplots(2,2,figsize=(12,12),layout="constrained")
    for ax,(label,values) in zip(axes.flat,comparison.items()):
        mapped_footprints(ax,districts,children,values,label)
    axes[0,0].legend(handles=[Patch(color=figs.HOT,label="Clustered measured footprint")],fontsize=8)
    paths.append(figs.save(fig,output,"hdbscan_method_maps"))

    fig,ax=plt.subplots(figsize=(8,8),layout="constrained")
    figs.base_map(ax,districts,"D–E agreement on lower-profile measured children")
    colors={"Both":figs.TEAL,"D only":"#9171a1","E only":figs.HOT,"Noise in both":"#92958b"}
    for label,color in colors.items():
        group=agreement.loc[agreement.agreement.eq(label)]
        if len(group): group.plot(ax=ax,color=color,linewidth=0)
    ax.legend(handles=[Patch(color=color,label=label) for label,color in colors.items()],fontsize=8)
    paths.append(figs.save(fig,output,"hdbscan_d_e_agreement"))
    return paths


def model_figures(fit, parents, edges, compactness, output):
    paths=[]
    fig,ax=plt.subplots(figsize=(12,5),layout="constrained")
    fit.estimator.condensed_tree_.plot(axis=ax,select_clusters=False,label_clusters=False,log_size=True,colorbar=True)
    ax.set_title("Selected HDBSCAN condensed tree")
    paths.append(figs.save(fig,output,"hdbscan_condensed_tree"))

    fig,axes=plt.subplots(1,2,figsize=(12,5),layout="constrained")
    for ax, (_, group) in zip(axes,compactness.nlargest(2,"diameter_km").iterrows()):
        cluster=group.cluster_label
        same=(fit.labels[edges["first"]]==cluster)&(fit.labels[edges["second"]]==cluster)
        for _,edge in edges.loc[same].iterrows():
            pair=parents.iloc[[int(edge["first"]),int(edge["second"])]]
            ax.plot(pair.centroid_lon,pair.centroid_lat,
                    color=figs.HOT if edge.geodesic_km>3 else "0.55",linewidth=.8)
        points=parents.iloc[np.flatnonzero(fit.labels==cluster)]
        figs.points(ax,points,figs.TEAL,5)
        ax.set(title=f"E-{int(cluster)+1:03d}: {group.diameter_km:.1f} km diameter",xlabel="Longitude",ylabel="Latitude")
    axes[0].legend(handles=figs.point_legend({"Parents":figs.TEAL,"MST edge >3 km":figs.HOT,
                                               "MST edge ≤3 km":"0.55"}),fontsize=8)
    paths.append(figs.save(fig,output,"hdbscan_mst_examples"))
    return paths


def retention_charts(retention, comparison, footprints, output):
    fig,axes=plt.subplots(2,3,figsize=(15,9),layout="constrained")
    for ax, field, order_, title in [
        (axes[0,0],"density_band",[*DENSITY_LABELS,"Missing"],"Child retention by measured density"),
        (axes[0,1],"parent_density_band",[*DENSITY_LABELS,"Missing"],"Parent retention by parent density"),
        (axes[0,2],"adaptive_zoom",["14","15","16"],"Child retention by parent zoom"),
        (axes[1,0],"measurement_density_band",["0–5","6–15","16–30","31+","nan"],"Nearby measurement density"),
    ]:
        column="parent_retention_pct" if field=="parent_density_band" else "child_retention_pct"
        values=retention.loc[retention.stratum_type.eq(field)].pivot(index="stratum",columns="experiment",values=column)
        values.reindex(order_).plot.bar(ax=ax,rot=25,color=["#8596ac",figs.TEAL,figs.HOT])
        ax.set(title=title,ylabel="Retained (%)",xlabel="")
    axes[1,1].bar(comparison.experiment,comparison.measured_area_km2,color=figs.TEAL)
    axes[1,1].set(title="A–E measured area",ylabel="km²")
    axes[1,2].bar(comparison.experiment,comparison.population/1e6,color=figs.HOT)
    axes[1,2].set(title="A–E estimated residents",ylabel="Millions")
    result=[figs.save(fig,output,"hdbscan_representation")]

    fig,axes=plt.subplots(2,3,figsize=(15,8),layout="constrained")
    for ax,field,title in zip(axes[0],["persistence","parents","diameter_km"],
                              ["Cluster persistence","Cluster size (parents)","Geographical diameter (km)"]):
        ax.hist(footprints[field].dropna(),bins=25,color=figs.TEAL)
        ax.set(title=title,ylabel="Hotspots")
    biggest=footprints.nlargest(10,"population").sort_values("population")
    axes[1,0].barh(biggest.hotspot_id,biggest.population/1e6,color=figs.HOT)
    axes[1,0].set(title="Largest represented population",xlabel="Estimated residents (millions)")
    strongest=footprints.loc[~footprints.small_sample_flag].nlargest(10,"parent_concentration_ratio").sort_values(
        "parent_concentration_ratio"
    )
    axes[1,1].barh(strongest.hotspot_id,strongest.parent_concentration_ratio,color=figs.HOT)
    axes[1,1].axvline(1,linestyle="--",color="0.5")
    axes[1,1].set(title="Highest parent-based concentration",xlabel="Local share / overall share")
    axes[1,2].scatter(footprints.child_concentration_ratio,footprints.parent_concentration_ratio,
                      s=14,c=np.where(footprints.small_sample_flag,"#999999",figs.TEAL))
    limits=[0,max(footprints.child_concentration_ratio.max(),footprints.parent_concentration_ratio.max())]
    axes[1,2].plot(limits,limits,color="0.6",linewidth=.7)
    axes[1,2].set(title="Concentration by denominator",xlabel="Child-based",ylabel="Parent-based")
    result.append(figs.save(fig,output,"hdbscan_hotspot_profiles"))
    return result
