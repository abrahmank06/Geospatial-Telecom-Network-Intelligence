# Static storage and map delivery

**Recommend versioned, compressed JSON records and on-demand GeoJSON.** Serve same-origin static files with Content-Encoding gzip, immutable version paths and a short-lived snapshot pointer. Cache the small overview and methodology first. Fetch units for the national location layer, then evidence and hotspot projections by page. Fetch the child ledger once on first membership or footprint aggregation request. Retain GeoParquet as the analytical source.

## Measured serialization

These are in-memory Python measurements of the proposed field projections on 2025Q1, in decimal bytes. No browser or network timings were collected.

| Payload | Raw bytes | gzip bytes |
|---|---:|---:|
| Units JSON | 16,224,004 | 2,420,444 |
| Evidence JSON | 13,447,104 | 1,562,543 |
| Child ledger JSON | 28,031,386 | 3,256,026 |
| D JSON | 263,755 | 42,347 |
| E JSON | 76,718 | 17,735 |
| E support JSON | 448,356 | 42,595 |
| Regions GeoJSON | 161,949 | 60,020 |
| Districts GeoJSON | 937,532 | 313,762 |
| All clipped children GeoJSON | 16,696,750 | 1,196,718 |
| Units Snappy Parquet | 1,995,694 | 1,788,209 |
| Evidence Snappy Parquet | 1,261,088 | 1,062,697 |
| Children Snappy Parquet | 2,575,713 | 2,220,198 |

The 57,105 polygons contain 285,599 coordinates. Grouped by assigned district the 126 compressed chunks range from 272 to 49,650 bytes with a median of 4,885. These are measurements of separate encodings. Overview and methodology payloads have yet to be built.

Reproduce using the project environment from the repository root. This reads the projections in contract order without writing analytical data.

```python
import gzip, io, json
from pathlib import Path
import geopandas as gpd
import pandas as pd

spec = json.loads(Path("dashboard_planning/data_contracts.json").read_text(encoding="utf8"))
def measure(label, data):
    print(label, len(data), len(gzip.compress(data, compresslevel=6, mtime=0)))

for name in ["units", "children", "evidence", "primary", "exploratory", "e_support",
             "regions", "districts", "footprints"]:
    fields = spec["datasets"][name]["fields"]
    alias = next(iter(fields.values()))["source"].split(".")[0]
    path = spec["sources"][alias]
    frame = gpd.read_file(path) if path.endswith(".geojson") else gpd.read_parquet(path)
    rows = frame[list(fields)]
    if name == "e_support":
        rows = rows[rows.hotspot_id.notna()]
    if name in ["regions", "districts", "footprints"]:
        geo = gpd.GeoDataFrame(rows, geometry=list(fields)[-1], crs=4326)
        measure(name, geo.to_json(drop_id=True, separators=(",", ":")).encode())
        if name == "footprints":
            for key, part in geo.groupby(frame.district_id):
                measure(key, part.to_json(drop_id=True, separators=(",", ":")).encode())
    else:
        measure(name, rows.to_json(orient="records", double_precision=15).encode())
        if name in ["units", "children", "evidence"]:
            buf = io.BytesIO()
            rows.to_parquet(buf, index=False, compression="snappy")
            measure(name + "_parquet", buf.getvalue())
```

## Trade-offs

Loading all three main record arrays together would require about 57.7 MB of decompressed JSON text before object allocation, indexes or map copies. This arithmetic estimate is not a heap measurement. Parse large payloads in a worker if profiling shows blocking. Index IDs and parent-to-child offsets once. Share filtered IDs and avoid copying full rows into application state or every map feature.

- JSON has native parsing and simple filters. GeoJSON fits map features but repeats properties. Attach only IDs and styling values to map sources.
- Parquet reduces projected transfer and supports column selection with a decoder. GeoParquet preserves CRS and exact shapes for offline processing. Both add client decoding and integration work. Consider a columnar client if real devices show excessive memory use or repeated joins. [DuckDB-Wasm](https://duckdb.org/docs/stable/clients/wasm/overview) adds a SQL runtime and worker assets.
- [FlatGeobuf](https://flatgeobuf.org/) supports indexed spatial reads but adds range hosting and decoding. [PMTiles](https://docs.protomaps.com/pmtiles/) enables range-based tiled display and is a candidate for larger or multi-quarter layers. Tile clipping and duplication make display tiles unsuitable as the statistical ledger. The measured district payloads favour ordinary files for this snapshot.

## Rendering and attribution

Suggested zoom thresholds require device testing. At z0–6 show province outlines and clustered parent centroids, with separate D and E symbols. At z7–10 show individual locations, district outlines and selected hotspot highlights. At z11+ request district chunks intersecting the viewport, plus every district associated with selected IDs. Derive chunk bounding boxes from actual child bounds to avoid missing cross-border tiles. Cache recently used chunks. Hover looks up the ID locally. Click pins the selection while geometry loads. Cancel stale requests.

Show solid D and dashed E outlines with distinct labels. Preserve gaps by displaying constituent measured children or their exact dissolved union. Never fill a bounding box or hull as coverage. Label centroids as indicators. Optional quadkey outlines require separate styling. Simplify administrative display copies only, preserving shared edges. All reported values come from the ledger.

Default to a self-hosted neutral background and local administrative overlays. Confirm the supplied boundary edition, source attribution and redistribution terms for all three providers before publication. A commercial basemap adds provider terms, credentials, network availability and cost. Standard OpenStreetMap tiles require visible attribution, compliant requests and caching, prohibit bulk prefetch and offer best-effort availability. Avoid an automatic fallback to public tiles. [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/) · [geoBoundaries](https://www.geoboundaries.org/)
