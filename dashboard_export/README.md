# PakConnect static data release

From the repository root, using the existing Python 3.12 environment, run

```powershell
.\.venv\Scripts\python.exe -m src.dashboard_export
```

The command requires the original local Datasets tree and all files in the [Stage 1 manifest](../dashboard_planning/audit_validation.json). It checks SHA-256 before and after export. A fresh checkout that lacks the ignored analytical files needs a copy of the audited inputs. Preserve byte content including line endings. Investigate hash mismatches before regenerating a baseline.

The [exporter](../src/dashboard_export.py) stages the complete release, calls the [read-back validator](../src/dashboard_validation.py), then replaces the generated snapshot. A failed validation leaves the previous snapshot available. Use a single writer and keep manual files outside the generated directory. The local reports cover the latest run.

- [Release manifest](2025Q1-v1/manifest.json) lists the assets relative to its own directory. Resolve each path against the manifest URL so repository subpaths work. The manifest excludes itself from its hash list.
- [Chunk index](2025Q1-v1/chunk_index.json) maps assigned districts to bounding boxes and local polygons.
- [Validation](export_validation.json), [measurements](export_benchmarks.csv) and [report](export_report.md) stay outside the release.
- [Release contract](data_contracts.md) lists the changes to the Stage 1 field dictionary.

## Loading order

| Page | Initial records | On demand |
|---|---|---|
| Overview | manifest, overview, regions, centroids | districts |
| Network Explorer | units | evidence, children and intersecting geometry chunks |
| Hotspots | primary | exploratory, e_support, d_stability, D_sensitivity, E_sensitivity and child details |
| Anomalies | evidence and units | children and footprints |
| Investigations | evidence, units and primary | children for combined coverage, methodology for definitions |
| Methodology | methodology | validation status from manifest |

Use the local boundary files as the analytical basemap. The export uses ordinary JSON and GeoJSON. No special headers, range requests or client decompression are required. Gzip figures estimate potential transfer savings only. The application and browser performance remain untested.

**Local use only pending publication review.** Confirm attribution, redistribution and downloadable data rights for Ookla, WorldPop and the supplied geoBoundaries files. Only the version directory is intended for eventual inclusion in a static build. Keep analytical inputs, planning records, code and audit logs outside that public directory.
