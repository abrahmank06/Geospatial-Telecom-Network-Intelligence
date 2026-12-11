"""Integrate local Ookla, GeoBoundaries and WorldPop data."""

import argparse
import json
from pathlib import Path
from time import perf_counter

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
from rasterio.windows import Window, from_bounds
import shapely

from .feature_engineering import add_features
from .spatial_aggregation import AREA_CRS, CATEGORIES, aggregate_tiles

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "Datasets"
OUTPUT = DATA / "processed"
OOKLA = DATA / "ookla_pakistan.parquet"
BOUNDARY = DATA / "geoBoundaries-PAK-ADM2.geojson"
WORLDPOP = DATA / "pak_pop_2025_CN_100m_R2024B_v1.tif"


def area(geometries):
    return gpd.GeoSeries(geometries, crs=4326).to_crs(AREA_CRS).area.to_numpy()


def load_districts():
    """Check district keys and topology before using the supplied footprint."""
    districts = gpd.read_file(BOUNDARY).to_crs(4326).rename(
        columns={"shapeID": "district_id", "shapeName": "district_name"}
    )
    invalid = ~districts.geometry.is_valid
    districts.loc[invalid, "geometry"] = districts.loc[invalid].geometry.make_valid()
    if (
        districts.geometry.isna().any() or districts.geometry.is_empty.any()
        or not districts.geom_type.isin(["Polygon", "MultiPolygon"]).all()
        or not districts.geometry.is_valid.all()
        or districts["district_id"].isna().any() or not districts["district_id"].is_unique
        or districts["district_name"].isna().any()
    ):
        raise ValueError("Districts must have usable polygon geometry and unique identifiers.")
    left, right = districts.sindex.query(districts.geometry, predicate="intersects")
    pairs = left < right
    overlaps = area(shapely.intersection(districts.geometry.array[left[pairs]],
                                         districts.geometry.array[right[pairs]]))
    return districts, {
        "districts": len(districts), "repaired": int(invalid.sum()),
        "positive_area_overlap_pairs": int((overlaps > 0).sum()),
        "overlap_pairs_over_1_m2": int((overlaps > 1).sum()),
        "max_pair_overlap_km2": float(overlaps.max(initial=0) / 1e6),
        "bounds": districts.total_bounds.tolist(),
        "reference_year": "2019 per project plan, unverified in local file",
    }


def clip_to_country(tiles, country):
    """Retain full polygons and calculate the analysis footprint separately."""
    shapely.prepare(country)
    footprints = tiles.geometry.copy()
    border = ~shapely.covers(country, footprints.array)
    footprints.loc[border] = shapely.intersection(footprints.loc[border].array, country)
    return footprints


def assign_districts(tiles, districts):
    """Use unique within matches, then largest positive overlap for other tiles."""
    points = gpd.GeoDataFrame(
        geometry=gpd.points_from_xy(tiles.centroid_lon, tiles.centroid_lat), crs=4326
    )
    if not (points.crs == districts.crs == tiles.crs):
        raise ValueError("District join requires a shared CRS.")
    hits = points.sjoin(districts[["geometry"]], how="inner", predicate="within")
    counts = hits.groupby(level=0).size().reindex(tiles.index, fill_value=0)
    unique = hits.loc[~hits.index.duplicated(keep=False), "index_right"]
    matches = unique.reindex(tiles.index)
    status = np.where(counts == 1, "centroid", "unmatched").astype(object)
    for index, tile in tiles.loc[counts != 1, "geometry"].items():
        candidates = districts.sindex.query(tile, predicate="intersects")
        overlaps = area(shapely.intersection(districts.geometry.array[candidates], tile))
        best = overlaps.max(initial=0)
        winners = candidates[np.isclose(overlaps, best, rtol=0, atol=1e-6)]
        if best > 0 and len(winners) == 1:
            matches.loc[index] = winners[0]
            status[index] = "largest_overlap"
    tiles["district_id"] = matches.map(districts["district_id"])
    tiles["district_name"] = matches.map(districts["district_name"])
    tiles["district_assignment_method"] = status
    return {
        "centroid_matched": int((counts == 1).sum()),
        "centroid_unmatched": int((counts == 0).sum()),
        "centroid_ambiguous": int((counts > 1).sum()),
        "fallback_assigned": int((status == "largest_overlap").sum()),
        "final_unmatched": int((status == "unmatched").sum()),
    }


def extract_population(footprints, raster):
    """Sum pixel counts weighted by equal-area overlap, and track valid area."""
    if raster.crs is None or raster.count != 1 or not raster.transform.is_rectilinear:
        raise ValueError("Expected a single-band, rectilinear population raster with CRS.")
    shapes = footprints.to_crs(raster.crs)
    if shapes.crs != raster.crs:
        raise ValueError("Population extraction CRS mismatch.")
    # Transform pixel and clipped overlap areas in batches to limit memory.
    populations = np.full(len(shapes), np.nan)
    coverage = np.full(len(shapes), np.nan)
    total_area = footprints.to_crs(AREA_CRS).area.to_numpy()
    bounds = shapes.bounds.to_numpy()
    transform = raster.transform
    for start in range(0, len(shapes), 1000):
        ids, pixels, intersections, counts = [], [], [], []
        for index in range(start, min(start + 1000, len(shapes))):
            if total_area[index] <= 0:
                continue
            window = from_bounds(*bounds[index], transform=transform)
            x0, y0 = max(0, int(np.floor(window.col_off))), max(0, int(np.floor(window.row_off)))
            x1 = min(raster.width, int(np.ceil(window.col_off + window.width)))
            y1 = min(raster.height, int(np.ceil(window.row_off + window.height)))
            coverage[index] = 0
            if x1 <= x0 or y1 <= y0:
                continue
            values = raster.read(1, window=Window(x0, y0, x1-x0, y1-y0), masked=True)
            rr, cc = np.where(~np.ma.getmaskarray(values) & np.isfinite(values.data))
            valid = values.data[rr, cc]
            if (valid < 0).any():
                raise ValueError("Negative unmasked population pixel.")
            if len(valid) == 0:
                continue
            xa, ya = transform * (cc + x0, rr + y0)
            xb, yb = transform * (cc + x0 + 1, rr + y0 + 1)
            boxes = shapely.box(np.minimum(xa, xb), np.minimum(ya, yb),
                                np.maximum(xa, xb), np.maximum(ya, yb))
            intersections.extend(shapely.intersection(boxes, shapes.iloc[index]))
            pixels.extend(boxes)
            ids.extend([index - start] * len(valid))
            counts.extend(valid)
        if ids:
            pixel_area = gpd.GeoSeries(pixels, crs=raster.crs).to_crs(AREA_CRS).area.to_numpy()
            overlap = gpd.GeoSeries(intersections, crs=raster.crs).to_crs(AREA_CRS).area.to_numpy()
            valid_area = np.bincount(ids, weights=overlap)
            estimate = np.bincount(ids, weights=np.asarray(counts) * overlap / pixel_area)
            observed = np.flatnonzero(valid_area > 0)
            populations[start + observed] = estimate[observed]
            coverage[start + observed] = np.minimum(1, valid_area[observed] / total_area[start + observed])
        if start % 10000 == 0 or start + 1000 >= len(shapes):
            print(f"Population windows processed: {min(start + 1000, len(shapes)):,}/{len(shapes):,}", flush=True)
    return populations, coverage


def compare_resolutions(layers):
    rows = []
    for zoom, tiles in layers.items():
        eligible = tiles["meets_modelling_threshold"]
        rows.append({
            "zoom_level": zoom, "measured_tiles": len(tiles), "total_tests": tiles.tests.sum(),
            "median_tests": tiles.tests.median(), "median_devices_lower_bound": tiles.devices_lower_bound.median(),
            "median_devices_upper_bound": tiles.devices_upper_bound.median(),
            **tiles.observation_reliability.value_counts().reindex(CATEGORIES, fill_value=0).to_dict(),
            "qualifying_tiles": eligible.sum(), "qualifying_pct": eligible.mean() * 100,
            "mean_measured_children": tiles.measured_child_tiles.mean(),
            "child_count_distribution": tiles.measured_child_tiles.value_counts().sort_index().to_json(),
            "qualifying_pakistan_area_km2": tiles.loc[eligible, "pakistan_geometry"].to_crs(AREA_CRS).area.sum() / 1e6,
        })
    return pd.DataFrame(rows)


def validate(tiles, source, expected_rows):
    """Raise on structural failures and return quality statistics."""
    numeric = tiles.select_dtypes(include="number")
    duplicates = int(tiles.duplicated(["quadkey", "quarter"]).sum())
    bad_geometry = int((~tiles.geometry.is_valid | tiles.geometry.is_empty).sum())
    missing_district = tiles.district_id.isna()
    checks = {
        "unique_keys": duplicates == 0,
        "geometry_and_crs": bad_geometry == 0 and tiles.crs.to_epsg() == 4326,
        "row_count": len(tiles) == expected_rows,
        "network_metrics": not tiles.filter(regex=r"^avg_").lt(0).any().any(),
        "population": (tiles.population.dropna() >= 0).all(),
        "areas": (tiles.tile_area_km2 > 0).all() and (tiles.pakistan_area_km2 >= 0).all(),
        "centroids": (tiles.centroid_lon.between(-180, 180) & tiles.centroid_lat.between(-90, 90)).all(),
        "counts": (tiles.devices_lower_bound.gt(0) & tiles.devices_lower_bound.le(tiles.devices_upper_bound)
                   & tiles.devices_upper_bound.le(tiles.tests)).all(),
        "tests_preserved": tiles.tests.sum() == source.tests.sum(),
        "finite": not np.isinf(numeric.to_numpy(dtype=float, na_value=np.nan)).any(),
        "missing_flags": tiles.population_missing_flag.equals(tiles.population.isna())
                         and tiles.district_unmatched_flag.equals(missing_district)
                         and tiles.district_name.isna().equals(missing_district),
        "child_counts": tiles.measured_child_tiles.between(1, tiles.possible_child_tiles).all(),
    }
    failed = [name for name, passed in checks.items() if not passed]
    if failed:
        raise ValueError(f"Validation failed: {failed}")
    return {
        "initial_rows": len(source), "final_rows": len(tiles), "duplicates": duplicates,
        "invalid_geometries": bad_geometry, "checks": dict.fromkeys(checks, True),
        "district_success_pct": float(100 * (~missing_district).mean()),
        "population_success_pct": float(100 * tiles.population.notna().mean()),
        "population_missing": int(tiles.population.isna().sum()),
        "population_zero": int(tiles.population.eq(0).sum()),
        "population_partial": int(tiles.population_valid_area_fraction.between(0, 0.999999, inclusive="neither").sum()),
        "zero_pakistan_area": int(tiles.pakistan_area_km2.eq(0).sum()),
        "missing_pct": (100 * tiles.isna().mean()).to_dict(),
        "reliability": tiles.observation_reliability.value_counts().to_dict(),
        "numeric_summary": json.loads(numeric.describe().to_json()),
    }


def run(zoom=16, output=OUTPUT):
    """Build the master dataset and diagnostics from the three local inputs."""
    started = perf_counter()
    for path in (OOKLA, BOUNDARY, WORLDPOP):
        if not path.is_file():
            raise FileNotFoundError(path)
    source = gpd.read_parquet(OOKLA)
    if source.empty or source.crs is None or source.crs.to_epsg() != 4326 or not (
        source.geometry.is_valid & ~source.geometry.is_empty & source.geom_type.eq("Polygon")
    ).all():
        raise ValueError("Expected nonempty valid Ookla polygons in EPSG:4326.")
    districts, boundary_report = load_districts()
    country = districts.geometry.union_all()
    layers = {}
    for level in (16, 15, 14):
        layer = aggregate_tiles(source, level)
        layer["pakistan_geometry"] = clip_to_country(layer, country)
        layers[level] = layer
    comparison = compare_resolutions(layers)
    tiles = layers[zoom]
    expected_rows = len(tiles)
    district_report = assign_districts(tiles, districts)
    with rasterio.Env(GDAL_CACHEMAX=128 * 1024**2), rasterio.open(WORLDPOP) as raster:
        native_country = gpd.GeoSeries([country], crs=4326).to_crs(raster.crs).iloc[0]
        raster_report = {
            "crs": str(raster.crs), "bounds": list(raster.bounds), "resolution": list(raster.res),
            "width": raster.width, "height": raster.height, "bands": raster.count,
            "dtype": raster.dtypes[0], "nodata": raster.nodata, "year": 2025,
            "units": "people per pixel", "tags": raster.tags(),
            "bounds_cover_district_union": bool(shapely.box(*raster.bounds).covers(native_country)),
        }
        tiles["population"], tiles["population_valid_area_fraction"] = extract_population(
            tiles["pakistan_geometry"], raster
        )
        if zoom < 16:
            child = layers[16]
            child_pop, _ = extract_population(child["pakistan_geometry"], raster)
            totals = child.assign(parent=child.quadkey.str[:zoom], child_pop=child_pop).groupby(
                ["parent", "quarter"]
            ).child_pop.agg(population_measured_children=lambda x: x.sum(min_count=1),
                           children_with_population="count")
            tiles = tiles.join(totals, on=["quadkey", "quarter"], validate="one_to_one")
    tiles = add_features(tiles)
    report = validate(tiles, source, expected_rows)
    report.update(zoom_level=zoom, boundary=boundary_report, district_assignment=district_report,
                  raster=raster_report, modelling_minimum={"tests": 20, "devices_upper_bound": 5},
                  population_method="Equal-area weighting over valid pixels intersecting Pakistan footprint. Partial coverage is retained and reported.")
    output.mkdir(parents=True, exist_ok=True)
    path = output / "pakistan_telecom.parquet"
    tiles.to_parquet(path, index=False)
    restored = gpd.read_parquet(path)
    pd.testing.assert_frame_equal(tiles.reset_index(drop=True), restored)
    if restored.crs != tiles.crs or restored.pakistan_geometry.crs != tiles.pakistan_geometry.crs:
        raise ValueError("GeoParquet CRS round trip failed.")
    tiles.drop(columns=["geometry", "pakistan_geometry"]).to_csv(output / "pakistan_telecom.csv", index=False)
    comparison.to_csv(output / "resolution_comparison.csv", index=False)
    from .spatial_diagnostics import plot_diagnostics
    plot_diagnostics(tiles, districts, comparison, output)
    report["elapsed_seconds"] = round(perf_counter() - started, 1)
    (output / "spatial_integration_report.json").write_text(
        json.dumps(report, indent=2, allow_nan=False), encoding="utf-8"
    )
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zoom", type=int, default=16, choices=[14, 15, 16])
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    result = run(args.zoom, args.output)
    print(f"Verified {result['final_rows']:,} rows in {result['elapsed_seconds']} seconds.")
