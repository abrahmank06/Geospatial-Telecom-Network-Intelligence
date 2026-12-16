"""Interactive evidence views and static distribution diagnostics."""

import html
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import plotly.graph_objects as go
from plotly.subplots import make_subplots

from . import dbscan_figures as style

LABELS = {
    "avg_d_mbps":"Download (Mbps)","avg_u_mbps":"Upload (Mbps)","avg_lat_ms":"Latency (ms)",
    "median_parent_avg_d_mbps":"Median download (Mbps)","median_parent_avg_u_mbps":"Median upload (Mbps)",
    "median_parent_avg_lat_ms":"Median latency (ms)","ifa_percentile":"IF-A anomaly percentile",
    "population":"Estimated residents","population_density":"Residents per km²",
    "eligible_neighbours_3km":"Eligible neighbours within 3 km",
    "adverse_pct":"Adverse parents (%)","parent_concentration_ratio":"Parent concentration ratio",
    "distinct_parents":"Distinct parents","severity_mean":"Mean adverse-direction rank",
    "severity_max":"Maximum adverse-direction rank",
}
LOG = {"population","population_density","avg_lat_ms","median_parent_avg_lat_ms",
       "eligible_neighbours_3km","distinct_parents","parent_concentration_ratio"}
COLORS = {"Lower Network Performance":"#be5028","Higher Network Performance":"#197d84",
          "Fewer than 20 parents":"#9d5483","20+ parents":"#197d84"}


def axis_label(column):
    label=LABELS.get(column,column)
    return f"log10(1 + {label})" if column in LOG else label


def coordinate(values,column):
    return np.log10(1+values) if column in LOG else values


def _hover(frame, fields):
    return frame[fields].astype("string").fillna("Unknown").to_numpy(dtype=str)


def scatter_grid(frame,pairs,title,is_parent=True,features=None):
    legend_groups=["network_profile","adverse_status"] if is_parent else ["denominator_status"]
    grouped=list(frame.groupby(legend_groups,observed=True))
    columns=3
    rows=(len(pairs)+columns-1)//columns
    fig=make_subplots(rows=rows,cols=columns,vertical_spacing=min(.14,.55/max(1,rows-1)),
                      subplot_titles=[f"{LABELS.get(x,x)} vs {LABELS.get(y,y)}" for x,y in pairs])
    details=(["quadkey","district_name","network_profile","adverse_status","observation_reliability",
              "spatial_membership","population","ifa_percentile"] if is_parent else
             ["hotspot_id","districts","distinct_parents","adverse_parents","adverse_pct",
              "population","parent_concentration_ratio"])
    if features:
        details=[*details,*[column for column in features if column not in details]]
    for index,(x,y) in enumerate(pairs):
        row,col=divmod(index,columns)
        for name,subset in grouped:
            label=name if isinstance(name,tuple) else (name,)
            display_name=" / ".join(label)
            use=subset.loc[subset[x].notna()&subset[y].notna()]
            fields=list(dict.fromkeys([*details,x,y]))
            template="<br>".join(f"{LABELS.get(key,key)}: %{{customdata[{i}]}}" for i,key in enumerate(fields))
            fig.add_trace(go.Scattergl(
                x=coordinate(use[x],x),y=coordinate(use[y],y),mode="markers",name=display_name,
                legendgroup=display_name,showlegend=index==0,customdata=_hover(use,fields),
                hovertemplate=template+"<extra></extra>",
                marker={"color":COLORS.get(label[0], "#197d84"),"size":5 if is_parent else 8,
                        "symbol":"diamond" if "IF-A adverse" in label or label[0]=="Fewer than 20 parents" else "circle",
                        "opacity":.53 if is_parent else .8},
            ),row=row+1,col=col+1)
        if not is_parent:
            notable=set(["D-002","D-011","D-185"])
            notable.update(frame.nlargest(1,"parent_concentration_ratio").hotspot_id)
            notable.update(frame.nlargest(1,"population").hotspot_id)
            note=frame.loc[frame.hotspot_id.isin(notable)]
            fig.add_trace(go.Scatter(x=coordinate(note[x],x),y=coordinate(note[y],y),
                mode="text",text=note.hotspot_id,textposition="top center",textfont={"size":9},
                hoverinfo="skip",showlegend=False),row=row+1,col=col+1)
        fig.update_xaxes(title_text=axis_label(x),row=row+1,col=col+1)
        fig.update_yaxes(title_text=axis_label(y),row=row+1,col=col+1)
    fig.update_layout(template="plotly_white",title=title,height=340*rows+115,
        legend={"orientation":"h","yanchor":"bottom","y":1.03,"font":{"size":10}},
        margin={"t":110,"r":28,"b":50,"l":60})
    fig.update_annotations(font_size=11)
    return fig


def scatter_matrix(frame,columns,title,is_parent):
    fig=go.Figure()
    field="network_profile" if is_parent else "denominator_status"
    fields=["quadkey","observation_reliability","adverse_status","spatial_membership"] if is_parent else [
        "hotspot_id","distinct_parents","adverse_pct"]
    hover="<br>".join(f"{label}: %{{customdata[{i}]}}" for i,label in enumerate(fields))+"<extra></extra>"
    for label,part in frame.groupby(field,observed=True):
        dimensions=[{"label":axis_label(name),"values":coordinate(part[name],name)} for name in columns]
        fig.add_trace(go.Splom(dimensions=dimensions,showupperhalf=False,name=label,
            diagonal={"visible":False},marker={"color":COLORS[label],"size":3 if is_parent else 6,"opacity":.5},
            customdata=_hover(part,fields),hovertemplate=hover))
    fig.update_layout(template="plotly_white",title=title,height=920,margin={"l":115,"b":90,"r":30})
    return fig


def interactive_reports(parents,hotspots,folder):
    pairs=[
        ("avg_d_mbps","avg_u_mbps"),("avg_d_mbps","avg_lat_ms"),("avg_u_mbps","avg_lat_ms"),
        ("avg_d_mbps","population"),("avg_u_mbps","population"),("avg_lat_ms","population"),
        ("ifa_percentile","avg_d_mbps"),("ifa_percentile","avg_u_mbps"),("ifa_percentile","avg_lat_ms"),
        ("ifa_percentile","population"),("population_density","ifa_percentile"),
        ("eligible_neighbours_3km","ifa_percentile"),
    ]
    hotspot_pairs=[
        ("population","median_parent_avg_d_mbps"),("population","median_parent_avg_u_mbps"),
        ("population","median_parent_avg_lat_ms"),("population","adverse_pct"),
        ("population","parent_concentration_ratio"),("parent_concentration_ratio","adverse_pct"),
        ("median_parent_avg_lat_ms","adverse_pct"),("distinct_parents","adverse_pct"),
        ("parent_concentration_ratio","distinct_parents"),
    ]
    adverse=parents.loc[parents.adverse_anomaly]
    reports={
        "parents_interactive": [
            scatter_grid(parents,pairs,"Eligible adaptive parents"),
            scatter_matrix(parents,["avg_d_mbps","avg_u_mbps","avg_lat_ms","population","ifa_percentile"],
                           "Parent scatterplot matrix",True),
        ],
        "adverse_parents_interactive": [
            scatter_grid(adverse,[("severity_max","population"),("avg_d_mbps","avg_lat_ms"),
                ("population_density","ifa_percentile")],"291 adverse parents"),
            scatter_grid(adverse.loc[adverse.outside_both_hotspot_footprints],
                [("severity_max","population"),("avg_d_mbps","avg_lat_ms"),
                 ("eligible_neighbours_3km","ifa_percentile")],"86 completely isolated adverse parents"),
            *[scatter_grid(adverse.loc[adverse.observation_reliability.eq(category)],
                [("avg_d_mbps","avg_lat_ms"),("severity_max","population"),
                 ("eligible_neighbours_3km","ifa_percentile")],f"Adverse parents · {category} reliability")
               for category in ("Low","Moderate","Higher")],
        ],
        "hotspots_interactive": [
            scatter_grid(hotspots,hotspot_pairs,"Experiment D hotspot evidence",False),
            scatter_matrix(hotspots,["median_parent_avg_d_mbps","median_parent_avg_u_mbps","median_parent_avg_lat_ms",
                "population","adverse_pct","parent_concentration_ratio"],"Hotspot scatterplot matrix",False),
        ],
    }
    paths=[]
    for name,figures in reports.items():
        path=folder/f"{name}.html"
        sections=[fig.to_html(full_html=False,include_plotlyjs=i==0,
                              config={"displaylogo":False,"responsive":True})
                  for i,fig in enumerate(figures)]
        title=html.escape(name.replace("_"," ").title())
        path.write_text(f'<!doctype html><html lang="en"><meta charset="utf-8"><title>{title}</title>'
                        '<body style="margin:20px;font-family:system-ui">'
                        '<p>Population is estimated within measured footprints. Log axes are shown as log10(1 + value). '
                        'Unknown values are omitted only from panels that require them.</p>'
                        + "".join(sections) + "</body></html>",encoding="utf-8")
        paths.append(path)
    return paths


def static_distributions(frame,columns,title,folder,name):
    fig,axes=plt.subplots(len(columns),3,figsize=(12,2.4*len(columns)),layout="constrained")
    for row,column in enumerate(columns):
        values=coordinate(frame[column].dropna(),column)
        label=axis_label(column)
        axes[row,0].hist(values,bins=33,color=style.TEAL)
        axes[row,0].set(xlabel=label,ylabel="Count")
        ordered=np.sort(values)
        axes[row,1].step(ordered,np.arange(1,len(ordered)+1)/len(ordered),where="post",color=style.TEAL)
        axes[row,1].set(xlabel=label,ylabel="Empirical CDF",ylim=(0,1.02))
        axes[row,2].boxplot(values,orientation="horizontal",showfliers=True,flierprops={"markersize":2})
        axes[row,2].set(xlabel=label,yticks=[])
    fig.suptitle(title+" · histograms, ECDFs and box plots")
    return save(fig,folder,name)


def save(fig,folder,name):
    path=folder/f"{name}.png"
    fig.savefig(path,dpi=160,facecolor="white")
    plt.close(fig)
    return path


def correlation_plot(matrix,title,folder,name):
    fig,ax=plt.subplots(figsize=(10,8),layout="constrained")
    labels=[LABELS.get(col,col) for col in matrix]
    colors=ax.imshow(matrix,vmin=-1,vmax=1,cmap="RdBu_r")
    ax.set_xticks(range(len(labels)),labels,rotation=50,ha="right",fontsize=8)
    ax.set_yticks(range(len(labels)),labels,fontsize=8)
    for i,j in np.ndindex(matrix.shape):
        value=matrix.iat[i,j]
        ax.text(j,i,f"{value:.2f}",ha="center",va="center",fontsize=7,
                color="white" if abs(value)>.63 else "black")
    ax.set_title(title)
    fig.colorbar(colors,ax=ax,label="Spearman correlation")
    return save(fig,folder,name)


def evidence_plots(parents,hotspots,frontiers,districts,folder):
    fig,axes=plt.subplots(2,3,figsize=(14,8),layout="constrained")
    for ax,frame,x,y in [
        (axes[0,0],parents,"avg_d_mbps","avg_u_mbps"),(axes[0,1],parents,"avg_d_mbps","avg_lat_ms"),
        (axes[0,2],parents,"population","ifa_percentile"),
        (axes[1,0],hotspots,"population","adverse_pct"),
        (axes[1,1],hotspots,"parent_concentration_ratio","adverse_pct"),
        (axes[1,2],hotspots,"population","median_parent_avg_lat_ms"),
    ]:
        usable=frame[[x,y]].dropna()
        heat=ax.hexbin(coordinate(usable[x],x),coordinate(usable[y],y),gridsize=28,mincnt=1,bins="log",cmap="viridis")
        ax.set(xlabel=axis_label(x),ylabel=axis_label(y))
        fig.colorbar(heat,ax=ax,label="Count per bin")
    fig.suptitle("Measured evidence density · parents above, hotspots below")
    result=[save(fig,folder,"evidence_density")]

    fig,axes=plt.subplots(2,2,figsize=(12,9),layout="constrained")
    for row,(grain,frame) in enumerate([("Parents",parents),("Hotspots",hotspots)]):
        for ax,feature,objective in zip(axes[row],["severity_mean","severity_max"],
                ["Mean adverse rank plus resident exposure","Max adverse rank plus resident exposure"]):
            sample=frame.loc[frame.population.notna()]
            edge=frontiers.loc[frontiers.grain.eq(grain)&frontiers.objectives.eq(objective)].sort_values("population")
            ax.scatter(coordinate(sample.population,"population"),sample[feature],s=5,alpha=.24,color=style.TEAL)
            ax.plot(coordinate(edge.population,"population"),edge[feature],color=style.HOT,marker="o",markersize=4,
                    label=f"{len(edge)} frontier units")
            ax.set(title=f"{grain} · {LABELS[feature]}",xlabel=axis_label("population"),ylabel="Adverse-direction rank")
            ax.legend(fontsize=8)
    result.append(save(fig,folder,"pareto_tradeoffs"))

    fig,axes=plt.subplots(1,2,figsize=(13,7),layout="constrained")
    for ax,subset,title in [
        (axes[0],parents.loc[parents.adverse_anomaly],"291 IF-A adverse parents"),
        (axes[1],parents.loc[parents.adverse_anomaly & parents.outside_both_hotspot_footprints],
         "86 adverse parents outside both hotspot methods"),
    ]:
        style.base_map(ax,districts,title)
        subset.plot(ax=ax,color=style.HOT,linewidth=0)
        from matplotlib.patches import Patch
        ax.legend(handles=[Patch(color=style.HOT,label="Measured footprint")],fontsize=8,loc="upper left")
    result.append(save(fig,folder,"adverse_measured_footprints"))
    return result
