"""Investigate disjoint, reliability-driven aggregation of measured tiles."""

import geopandas as gpd
import pandas as pd
import shapely

from .spatial_aggregation import AREA_CRS, aggregate_tiles

KEYS = ["quadkey", "quarter"]


def adaptive_tiles(source):
    """Keep qualifying groups at zooms 16/15 and emit all residuals at 14.

    Return units and a source-to-unit crosswalk. Coarse footprints are unions
    of their assigned measured children and can be disconnected.
    """
    remaining = source.reset_index(drop=True).copy()
    layers, crosswalks = [], []
    for zoom in (16, 15, 14):
        if remaining.empty:
            break
        candidates = aggregate_tiles(remaining, zoom)
        chosen = candidates if zoom == 14 else candidates.loc[candidates.meets_modelling_threshold]
        chosen = chosen.copy()

        assignments = remaining[KEYS + ["tests", "geometry"]].rename(
            columns={"quadkey": "source_quadkey", "tests": "source_tests"}
        )
        assignments["quadkey"] = assignments.source_quadkey.str[:zoom]
        assignments = assignments.merge(chosen[KEYS], on=KEYS, validate="many_to_one")
        if zoom < 16 and not chosen.empty:
            footprints = assignments.groupby(KEYS).geometry.agg(
                lambda geometries: shapely.union_all(geometries.array)
            )
            chosen["geometry"] = gpd.GeoSeries(
                footprints.reindex(pd.MultiIndex.from_frame(chosen[KEYS])).array,
                index=chosen.index, crs=source.crs,
            )
            centers = chosen.to_crs(AREA_CRS).centroid.to_crs(source.crs)
            chosen["centroid_lon"], chosen["centroid_lat"] = centers.x, centers.y

        layers.append(chosen)
        crosswalks.append(assignments.drop(columns="geometry"))
        assigned = pd.MultiIndex.from_frame(assignments[["source_quadkey", "quarter"]])
        remaining = remaining.loc[~pd.MultiIndex.from_frame(remaining[KEYS]).isin(assigned)]

    units = pd.concat(layers, ignore_index=True)
    crosswalk = pd.concat(crosswalks, ignore_index=True)
    validate_partition(source, units, crosswalk)
    return units, crosswalk


def validate_partition(source, units, crosswalk):
    """Check exclusive membership, counts, and positive-area overlap by quarter."""
    membership = crosswalk.set_index(["source_quadkey", "quarter"]).source_tests
    expected = source.set_index(KEYS).tests
    membership.index = membership.index.set_names(KEYS)
    pd.testing.assert_series_equal(membership.sort_index(), expected.sort_index(), check_names=False)
    assigned = crosswalk.groupby(KEYS).source_tests.agg(["sum", "size"])
    unit_counts = units.set_index(KEYS)[["tests", "measured_child_tiles"]]
    pd.testing.assert_frame_equal(
        assigned.sort_index(), unit_counts.set_axis(["sum", "size"], axis=1).sort_index()
    )
    if not (units.geometry.is_valid & ~units.geometry.is_empty).all():
        raise ValueError("Adaptive footprints must be valid and nonempty.")
    for _, quarter in units.groupby("quarter"):
        left, right = quarter.sindex.query(quarter.geometry, predicate="intersects")
        pairs = left < right
        if shapely.relate_pattern(
            quarter.geometry.array[left[pairs]], quarter.geometry.array[right[pairs]], "2********"
        ).any():
            raise ValueError("Adaptive units have overlapping interiors.")
