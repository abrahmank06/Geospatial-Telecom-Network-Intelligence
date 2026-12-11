"""Save maps and distributions for reviewing spatial integration."""

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from .spatial_aggregation import CATEGORIES


def plot_diagnostics(tiles, districts, comparison, output):
    fig, axes = plt.subplots(2, 4, figsize=(19, 9), layout="constrained")

    def map_points(ax, subset, **kwargs):
        ax.scatter(subset.centroid_lon, subset.centroid_lat, **kwargs)

    for ax in (axes[0, 0], axes[0, 3], axes[1, 2]):
        districts.boundary.plot(ax=ax, color="0.65", linewidth=0.35)
        ax.set(xlabel="Longitude", ylabel="Latitude")
    map_points(axes[0, 0], tiles, s=0.4, color="#146c80")
    axes[0, 0].set_title("Measured tile centroids")
    missing = tiles.loc[tiles.population_missing_flag]
    map_points(axes[0, 3], missing, s=8, color="#ab304a")
    axes[0, 3].set_title(f"Missing population ({len(missing):,} tiles)")

    for ax, column, label in [
        (axes[0, 1], "population", "People per tile"),
        (axes[0, 2], "population_density", "People per km²"),
    ]:
        values = tiles[column].dropna()
        ax.hist(np.log10(1 + values), bins=40, color="#146c80")
        ax.set(title=label, xlabel=f"log10(1 + {label.lower()})", ylabel="Tiles")

    for ax, column, label in [
        (axes[1, 0], "avg_d_mbps", "Download speed (Mbps)"),
        (axes[1, 1], "tests", "Tests per tile"),
    ]:
        values = tiles[["population_density", column]].dropna()
        density = ax.hexbin(np.log10(1 + values.population_density), np.log10(1 + values[column]),
                            mincnt=1, gridsize=35, bins="log", cmap="viridis")
        ax.set(xlabel="log10(1 + people per km²)", ylabel=f"log10(1 + {label.lower()})")
        fig.colorbar(density, ax=ax, label="Tiles per bin")

    colors = ["#adb5bd", "#d49323", "#288781", "#273b85"]
    for category, color in zip(CATEGORIES, colors):
        subset = tiles.loc[tiles.observation_reliability.eq(category)]
        map_points(axes[1, 2], subset, s=2, label=category, color=color)
    axes[1, 2].set_title("Combined reliability")
    axes[1, 2].legend(markerscale=3, fontsize=8)

    shares = comparison.set_index("zoom_level")[CATEGORIES].div(comparison.measured_tiles.to_numpy(), axis=0)
    (100 * shares).plot.bar(ax=axes[1, 3], stacked=True, color=colors, rot=0)
    axes[1, 3].set(title="Reliability by zoom", xlabel="Quadkey zoom", ylabel="Measured tiles (%)")
    axes[1, 3].legend(fontsize=8)
    fig.savefig(output / "spatial_integration_diagnostics.png", dpi=160)
    plt.close(fig)
