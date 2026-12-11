"""Build complete Ookla parent tiles and aggregate measured children."""

import geopandas as gpd
import numpy as np
import shapely

SOURCE_ZOOM = 16
AREA_CRS = "EPSG:6933"
METRICS = ["avg_d_mbps", "avg_u_mbps", "avg_lat_ms"]
CATEGORIES = ["Very low", "Low", "Moderate", "Higher"]


def tile_polygon(quadkey):
    """Decode a Bing quadkey into its full longitude/latitude rectangle."""
    x = y = 0
    for digit in map(int, quadkey):
        x = 2 * x + (digit & 1)
        y = 2 * y + (digit >> 1)
    size = 2 ** len(quadkey)

    def latitude(row):
        return np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * row / size))))

    return shapely.box(
        360 * x / size - 180, latitude(y + 1),
        360 * (x + 1) / size - 180, latitude(y),
    )


def aggregate_tiles(source, zoom=SOURCE_ZOOM):
    """Aggregate metrics using tests as weights and retain device bounds."""
    if zoom not in (14, 15, 16):
        raise ValueError("Zoom must be 14, 15 or 16.")
    if not source["quadkey"].str.fullmatch(r"[0-3]{16}").fillna(False).all():
        raise ValueError("Expected valid zoom-16 quadkeys.")
    if source["quarter"].isna().any() or source.duplicated(["quadkey", "quarter"]).any():
        raise ValueError("Expected one row per quadkey and quarter.")
    if zoom == SOURCE_ZOOM:
        tiles = source.copy()
        tiles["devices_lower_bound"] = tiles["devices"]
        tiles["devices_upper_bound"] = tiles["devices"]
        tiles["measured_child_tiles"] = 1
    else:
        children = source.assign(quadkey=source["quadkey"].str[:zoom])
        keys = ["quadkey", "quarter"]
        groups = children.groupby(keys, sort=True)
        tiles = groups.agg(
            tests=("tests", "sum"),
            devices_lower_bound=("devices", "max"),
            devices_upper_bound=("devices", "sum"),
            measured_child_tiles=("devices", "size"),
        )
        for metric in METRICS:
            weights = children["tests"].where(children[metric].notna())
            weighted = children.assign(weight=weights, weighted=children[metric] * weights)
            sums = weighted.groupby(keys)[["weight", "weighted"]].sum(min_count=1)
            tiles[metric] = sums["weighted"] / sums["weight"].where(sums["weight"] > 0)
        tiles = tiles.reset_index()
        tiles = gpd.GeoDataFrame(tiles, geometry=tiles["quadkey"].map(tile_polygon), crs=4326)
    if tiles["tests"].sum() != source["tests"].sum():
        raise ValueError("Aggregation changed the total test count.")
    tiles["zoom_level"] = zoom
    tiles["possible_child_tiles"] = 4 ** (SOURCE_ZOOM - zoom)
    tiles["measured_child_fraction"] = tiles["measured_child_tiles"] / tiles["possible_child_tiles"]
    points = tiles.to_crs(AREA_CRS).centroid.to_crs(4326)
    tiles["centroid_lon"], tiles["centroid_lat"] = points.x, points.y
    tests, devices = tiles["tests"], tiles["devices_upper_bound"]
    higher = (tests >= 50) & (devices >= 10)
    moderate = (tests >= 20) & (devices >= 5)
    low = (tests >= 5) & (devices >= 3)
    if "observation_reliability" in tiles:
        tiles["tests_only_reliability"] = tiles["observation_reliability"]
    tiles["observation_reliability"] = np.select(
        [higher, moderate, low], ["Higher", "Moderate", "Low"], default="Very low"
    )
    tiles["low_observation_count"] = tests < 20
    tiles["meets_modelling_threshold"] = moderate
    return tiles
