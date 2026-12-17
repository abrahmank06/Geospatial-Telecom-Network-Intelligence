"""Static investigation views for the tagging notebook."""
import matplotlib.pyplot as plt
import numpy as np

from .investigation_tags import OUT, NAMES, METRICS

SHORT = dict(multi_metric="Multi-metric", single_extreme="Single extreme", high_exposure="Exposure",
             concentrated="Concentrated", isolated="Isolated", verify="Verify", adverse_concentration="Adverse share")
BLUE, RED = "#14657b", "#c74624"


def save(fig,name):
    fig.savefig(OUT/"figures"/(name+".png"),dpi=145,bbox_inches="tight")
    plt.close(fig)


def plots(df,flags,jaccard,cases,borders,hot):
    grain = "hotspots" if hot else "parents"
    flags = flags.fillna(False).astype(bool)
    labels = [SHORT[t] for t in flags]
    fig,(bar,heat) = plt.subplots(1,2,figsize=(12,5),layout="constrained")
    bars = bar.barh(labels,flags.sum(),color=BLUE)
    bar.bar_label(bars,padding=4)
    bar.set_xlim(0,flags.sum().max()*1.2)
    bar.invert_yaxis()
    bar.set_title(f"Tag frequency across {len(df):,} {grain}")
    heat.imshow(jaccard,vmin=0,vmax=1,cmap="Blues")
    for i,j in np.ndindex(jaccard.shape):
        v = jaccard.iloc[i,j]
        heat.text(j,i,f"{v:.2f}",ha="center",va="center",color="white" if v>.55 else "black")
    heat.set_xticks(range(6),labels,rotation=40,ha="right")
    heat.set_yticks(range(6),labels)
    heat.set_title("Pairwise Jaccard similarity")
    save(fig,grain+"_overlap")
    counts = flags.value_counts().head(18)
    fig,(bar,grid) = plt.subplots(2,1,figsize=(12,6),sharex=True,layout="constrained")
    bar.bar_label(bar.bar(range(len(counts)),counts,color=BLUE))
    bar.set_ylim(0,counts.max()*1.16)
    bar.set_title(f"Most frequent exact tag combinations · {grain} · empty column means no tags")
    for i,combo in enumerate(counts.index):
        y = np.flatnonzero(combo)
        grid.scatter([i]*6,range(6),color="#dae1e3")
        grid.plot([i]*len(y),y,"o-",color=BLUE)
    grid.set_yticks(range(6),labels)
    grid.set_xticks([])
    grid.invert_yaxis()
    save(fig,grain+"_upset")
    fig,axes = plt.subplots(2,2,figsize=(12,7),layout="constrained")
    metrics = ["median_parent_"+m for m in METRICS] if hot else METRICS
    for ax,key,label in zip(axes.flat,metrics+["population"],["Download Mbps","Upload Mbps","Latency ms","Estimated residents"]):
        ax.boxplot([df.loc[flags[t],key].dropna() for t in flags],vert=False,
                   flierprops=dict(markersize=2,alpha=.35))
        ax.set_yticks(range(1,7),labels)
        ax.set_xscale("symlog",linthresh=1)
        ax.set_title(label+" · log above 1")
    fig.suptitle(f"Distributions by tag · {grain} · known values")
    save(fig,grain+"_distributions")
    def national(ax,mask):
        borders.plot(ax=ax,color="#edf2f3",edgecolor="#899ca6",linewidth=.45)
        ax.scatter(df.centroid_lon,df.centroid_lat,s=3 if hot else .2,color="#91acb7",alpha=.45)
        ax.scatter(df.centroid_lon[mask],df.centroid_lat[mask],s=14 if hot else 4,color=RED,alpha=.75,lw=0)
        ax.set_axis_off()
    for t in flags:
        fig,ax = plt.subplots(figsize=(6,6))
        national(ax,flags[t])
        ax.set_title(f"{NAMES[t]}\n{flags[t].sum():,} {grain} in red · centroids indicate locations only")
        save(fig,grain+"_"+t)
    if hot:
        fig,axes = plt.subplots(2,3,figsize=(12,8),layout="constrained")
        for ax,t in zip(axes.flat,flags):
            national(ax,flags[t])
            ax.set_title(SHORT[t]+f" ({flags[t].sum()})")
        fig.suptitle("Primary D hotspots · red centroids indicate tagged locations, not coverage")
        save(fig,"primary_hotspots")
    fig,axes = plt.subplots(len(cases)//3,3,figsize=(12,3.9*(len(cases)//3)),squeeze=False,layout="constrained")
    for ax,(_,row) in zip(axes.flat,cases.iterrows()):
        x,y,right,top = row.geometry.bounds
        pad = max(right-x,top-y)*.25
        nearby = df.cx[x-pad:right+pad,y-pad:top+pad]
        nearby.plot(ax=ax,color="#d0dde2",edgecolor="white",linewidth=.4)
        cases.loc[[row.name]].plot(ax=ax,color=RED)
        ax.set(xlim=(x-pad,right+pad),ylim=(y-pad,top+pad))
        ax.set_title(row.hotspot_id if hot else row.district_name)
        ax.tick_params(labelsize=7)
        ax.locator_params(nbins=4)
    fig.suptitle("Measured footprints · case in red, nearby "+grain+" in grey · longitude and latitude")
    save(fig,grain+"_local")
