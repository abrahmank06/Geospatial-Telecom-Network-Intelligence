"""Figures for the fixed-grid DBSCAN hotspot analysis."""

import matplotlib.pyplot as plt
from matplotlib.colors import Normalize
from matplotlib.lines import Line2D
from matplotlib.patches import Patch
import numpy as np

from .dbscan_hotspots import EARTH_RADIUS_KM, HIGHER, LOWER, coordinates
from sklearn.neighbors import BallTree

BG = "#eeece6"
HOT = "#bd4422"
TEAL = "#117775"
NOISE = "#7e608f"
GRAY = "#9b9b94"


def base_map(ax, districts, title):
    districts.plot(ax=ax, color=BG, edgecolor="#bdbab0", linewidth=.3)
    ax.set(title=title, xlabel="Longitude", ylabel="Latitude")
    ax.set_aspect(1 / np.cos(np.radians(30)))


def points(ax, frame, color, size=3, **kwargs):
    ax.scatter(frame.centroid_lon, frame.centroid_lat, s=size, color=color, **kwargs)


def save(fig, output, name):
    path = output / f"dbscan_{name}.png"
    fig.savefig(path, dpi=190, facecolor="white")
    plt.close(fig)
    return path


def exploratory_figures(reference, candidates, districts, nearest, k_distances, output):
    fig, axes = plt.subplots(1, 3, figsize=(15, 6), layout="constrained")
    base_map(axes[0], districts, "All qualifying zoom-15 units")
    points(axes[0], reference.loc[reference.network_profile.eq(HIGHER)], TEAL, 2, label="Higher profile")
    points(axes[0], candidates, HOT, 2, label="Lower profile")
    axes[0].legend(markerscale=3, fontsize=8)
    base_map(axes[1], districts, "Lower-profile candidates")
    points(axes[1], candidates, HOT, 2)
    base_map(axes[2], districts, "Qualifying neighbours within 5 km")
    coord = coordinates(reference)
    density = BallTree(coord, metric="haversine").query_radius(
        coord, r=5 / EARTH_RADIUS_KM, count_only=True
    ) - 1
    # Plot sparsest points last so they remain visible over dense groups.
    order = np.argsort(-density)
    scatter = axes[2].scatter(reference.centroid_lon.iloc[order], reference.centroid_lat.iloc[order],
                              c=np.log1p(density[order]), cmap="viridis", s=3)
    fig.colorbar(scatter, ax=axes[2], label="log(1 + neighbour count)", shrink=.7)
    map_path = save(fig, output, "exploratory_maps")

    fig, axes = plt.subplots(1, 2, figsize=(12, 4), layout="constrained")
    axes[0].hist(nearest[nearest > 0], bins=np.geomspace(nearest[nearest > 0].min(), nearest.max(), 40), color=TEAL)
    axes[0].set(xscale="log", title="Nearest other lower-profile unit", xlabel="Distance (km)", ylabel="Units")
    for minimum, distance in k_distances.items():
        axes[1].plot(np.linspace(0, 100, len(distance)), np.sort(distance), label=f"min_samples={minimum}")
    axes[1].set(yscale="log", title="K-distance (includes the point itself)",
                xlabel="Ordered units (%)", ylabel="Radius (km)")
    axes[1].legend(fontsize=8)
    return map_path, save(fig, output, "neighbour_distances")


def parameter_figures(grid, configurations, candidates, districts, examples, output):
    fig, axes = plt.subplots(2, 3, figsize=(15, 8), layout="constrained")
    for ax, column, title in [(axes[0,0], "hotspots", "Hotspots"),
                              (axes[0,1], "noise_pct", "Noise (%)")]:
        for minimum, group in grid.groupby("min_samples"):
            ax.plot(group.epsilon_km, group[column], marker="o", label=f"min_samples={minimum}")
        ax.set(title=title, xlabel="Epsilon (km)", ylabel=title)
    axes[0,0].legend(fontsize=8)
    for epsilon, minimum in examples:
        labels, _ = configurations[epsilon, minimum]
        _, counts = np.unique(labels[labels >= 0], return_counts=True)
        axes[0,2].plot(np.arange(1, len(counts) + 1), np.sort(counts)[::-1],
                       label=f"{epsilon:g} km / {minimum}")
    axes[0,2].set(yscale="log", title="Cluster sizes by rank", xlabel="Rank", ylabel="Units per cluster")
    axes[0,2].legend(fontsize=8)
    for ax, column, title in zip(axes[1], ["hotspots", "noise_pct", "dbcv"],
                                 ["Hotspots", "Noise (%)", "Haversine DBCV"]):
        pivot = grid.pivot(index="min_samples", columns="epsilon_km", values=column)
        options = {"cmap":"RdBu", "vmin":-1, "vmax":1} if column == "dbcv" else {"cmap":"viridis"}
        heat = ax.imshow(pivot, aspect="auto", **options)
        for i, j in np.ndindex(pivot.shape):
            value = pivot.iat[i, j]
            ax.text(j, i, f"{value:.2f}" if column == "dbcv" and np.isfinite(value)
                    else f"{value:.0f}" if np.isfinite(value) else "NA", ha="center", va="center",
                    fontsize=8, color="black" if column == "dbcv" else "white")
        ax.set_xticks(range(len(pivot.columns)), [f"{x:g}" for x in pivot.columns])
        ax.set_yticks(range(len(pivot.index)), pivot.index)
        ax.set(title=title, xlabel="Epsilon (km)", ylabel="min_samples")
        fig.colorbar(heat, ax=ax)
    grid_path = save(fig, output, "parameter_grid")

    fig, axes = plt.subplots(1, len(examples), figsize=(15, 6), layout="constrained")
    for ax, (epsilon, minimum) in zip(axes, examples):
        base_map(ax, districts, f"{epsilon:g} km, min_samples={minimum}")
        labels, _ = configurations[epsilon, minimum]
        points(ax, candidates.iloc[labels < 0], NOISE, 2)
        points(ax, candidates.iloc[labels >= 0], HOT, 2)
    axes[0].legend(handles=point_legend({"Clustered lower profile":HOT, "Lower-profile noise":NOISE}),
                   fontsize=8)
    return grid_path, save(fig, output, "parameter_maps")


def point_legend(categories):
    return [Line2D([], [], marker="o", linestyle="", color=color, label=name, markersize=5)
            for name, color in categories.items()]


def hotspot_maps(units, footprints, districts, output):
    fig, axes = plt.subplots(1, 3, figsize=(16, 6), layout="constrained")
    status = {
        "Insufficient measurement evidence": GRAY,
        "Higher-performing qualifying unit": TEAL,
        "Lower-performing DBSCAN noise point": NOISE,
        "Lower-performing hotspot member": HOT,
    }
    base_map(axes[0], districts, "Hotspot classification")
    for label, color in status.items():
        points(axes[0], units.loc[units.evidence_status.eq(label)], color, 1.4)
    axes[0].legend(handles=point_legend(status), fontsize=7, loc="upper left")
    base_map(axes[1], districts, "DBSCAN core, border and noise")
    role = {"noise": NOISE, "border": "#dc9643", "core": HOT}
    points(axes[1], units.loc[units.network_profile.isna()], GRAY, 1, alpha=.5)
    for name, color in role.items():
        points(axes[1], units.loc[units.dbscan_role.eq(name)], color, 2.5)
    axes[1].legend(handles=point_legend({**role,"Insufficient evidence":GRAY}), fontsize=8)
    base_map(axes[2], districts, "Measured hotspot footprints")
    footprints.plot(ax=axes[2], color=HOT, linewidth=0)
    axes[2].legend(handles=[Patch(color=HOT, label="Measured footprint")], fontsize=8)
    maps = save(fig, output, "hotspot_maps")

    fig, axes = plt.subplots(1, 3, figsize=(14, 5), layout="constrained")
    top = footprints.nlargest(3, "population")
    for ax, (_, hotspot) in zip(axes, top.iterrows()):
        base_map(ax, districts, f"{hotspot.hotspot_id} · {hotspot.population:,.0f} estimated residents")
        local = units.loc[units.hotspot_id.eq(hotspot.hotspot_id)]
        points(ax, units.loc[units.network_profile.isna()], GRAY, 2, alpha=.5)
        points(ax, units.loc[units.dbscan_role.eq("noise")], NOISE, 3)
        footprints.loc[footprints.hotspot_id.eq(hotspot.hotspot_id)].plot(ax=ax, color=HOT)
        points(ax, local, "#242222", 4)
        west, south, east, north = hotspot.geometry.bounds
        pad = max(east - west, north - south) * .18
        ax.set(xlim=(west - pad, east + pad), ylim=(south - pad, north + pad))
    axes[0].legend(handles=[Patch(color=HOT, label="Measured footprint"),
                            *point_legend({"Cluster member":"#242222", "Noise":NOISE,
                                           "Insufficient evidence":GRAY})], fontsize=7)
    return maps, save(fig, output, "hotspot_detail")


def hotspot_charts(summary, neighbours, epsilon, district_summary, output):
    top = summary.nlargest(12, "population").set_index("hotspot_id").sort_values("population")
    local = neighbours.loc[neighbours.buffer_km.eq(epsilon)].nlargest(12, "concentration_ratio")
    fig, axes = plt.subplots(2, 3, figsize=(16, 10), layout="constrained")
    (top.population / 1e6).plot.barh(ax=axes[0,0], color=TEAL)
    axes[0,0].set(title="Largest represented populations", xlabel="Estimated residents (millions)")
    metrics = ["avg_d_mbps", "avg_u_mbps", "avg_lat_ms"]
    gaps = top[[f"{metric}_delta_vs_reference_median" for metric in metrics]].copy()
    for metric, column in zip(metrics, gaps):
        median = (top[f"{metric}_median"] - top[column]).replace(0, np.nan)
        gaps[column] = 100 * top[column] / median
    gaps.columns = ["Download", "Upload", "Latency"]
    gaps.plot.barh(ax=axes[0,1], color=[HOT, TEAL, NOISE])
    axes[0,1].axvline(0, color="0.3", linewidth=.7)
    axes[0,1].set(title="Performance vs qualifying-sample medians", xlabel="Difference (%)")
    top[["reliability_low","reliability_moderate","reliability_higher"]].rename(columns={
        "reliability_low":"Low","reliability_moderate":"Moderate","reliability_higher":"Higher",
    }).plot.barh(ax=axes[0,2], stacked=True, color=["#e0aa60",TEAL,"#243f7a"])
    axes[0,2].set(title="Evidence in largest-population hotspots", xlabel="Clustered units")
    axes[1,0].barh(local.hotspot_id[::-1], local.concentration_ratio[::-1], color=HOT)
    axes[1,0].axvline(1, color="0.3", linestyle="--")
    axes[1,0].set(title="Highest local lower-profile concentration", xlabel="Local share / qualifying-sample share")
    district = district_summary.groupby("district_name").measured_area_km2.sum().nlargest(12).sort_values()
    district.plot.barh(ax=axes[1,1], color=TEAL)
    axes[1,1].set(title="Districts with most represented measured area", xlabel="Measured hotspot footprint (km²)")
    sizes = summary.clustered_units
    axes[1,2].hist(sizes, bins=np.geomspace(sizes.min(), sizes.max() + 1, 20), color=HOT)
    axes[1,2].set(xscale="log", title="Final hotspot size distribution", xlabel="Clustered units", ylabel="Hotspots")
    return save(fig, output, "hotspot_profiles")


def sensitivity_map(children, scenarios, districts, output):
    fig, axes = plt.subplots(1, 3, figsize=(15, 6), layout="constrained")
    center = children.geometry.representative_point()
    for ax, (name, labels) in zip(axes, scenarios.items()):
        base_map(ax, districts, name)
        for mask, color in [(labels == -1, NOISE), (labels >= 0, HOT)]:
            ax.scatter(center.x[mask], center.y[mask], color=color, s=2)
    axes[0].legend(handles=point_legend({"Measured hotspot child":HOT, "Noise child":NOISE}), fontsize=8)
    return save(fig, output, "sensitivity_maps")
