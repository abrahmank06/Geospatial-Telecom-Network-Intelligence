"""Derive analysis features while keeping undefined ratios missing."""

from .spatial_aggregation import AREA_CRS


def add_features(tiles):
    tiles = tiles.copy()
    tiles["tile_area_km2"] = tiles.to_crs(AREA_CRS).area / 1e6
    tiles["pakistan_area_km2"] = tiles["pakistan_geometry"].to_crs(AREA_CRS).area / 1e6
    tiles["population_density"] = tiles["population"] / tiles["pakistan_area_km2"].where(
        tiles["pakistan_area_km2"] > 0
    )
    tiles["tests_per_1000_people"] = 1000 * tiles["tests"] / tiles["population"].where(
        tiles["population"] > 0
    )
    tiles["speed_ratio"] = tiles["avg_d_mbps"] / tiles["avg_u_mbps"].where(tiles["avg_u_mbps"] > 0)
    if "devices" in tiles:
        tiles["tests_per_device"] = tiles["tests"] / tiles["devices"].where(tiles["devices"] > 0)
        tiles["single_device_flag"] = tiles["devices"].eq(1)
    else:
        for ratio_bound, device_bound in [("lower", "upper"), ("upper", "lower")]:
            count = tiles[f"devices_{device_bound}_bound"]
            tiles[f"tests_per_device_{ratio_bound}_bound"] = tiles["tests"] / count.where(count > 0)
    tiles["population_missing_flag"] = tiles["population"].isna()
    tiles["district_unmatched_flag"] = tiles["district_id"].isna()
    return tiles
