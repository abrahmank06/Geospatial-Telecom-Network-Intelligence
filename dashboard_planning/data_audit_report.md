# PakConnect dashboard data audit · 2025Q1

**Stage 1 decision.** The frozen snapshot supports a static dashboard. All 16 reference counts reconciled. Publication rights and browser performance remain open. This directory contains planning documents only. No model, source export or frontend was built during the audit.

## Evidence and ownership

The [inventory](data_inventory.csv) covers 194 files under Datasets including 20 GeoParquet tables, a global Parquet, 149 CSVs, 18 JSON documents, two boundary layers, one raster and three model bundles. PNG and HTML presentation outputs are protected by hash but excluded from the data catalogue. CSV types are inferred with string identifiers. Missing counts omit zero entries. JSON schemas describe top-level documents. Raster dimensions are pixels. Joblib files are opaque and were never deserialized. Keys for supplementary tables are observed candidates, not database constraints. Repeated IDs in multi-scenario and child tables are expected. [Checks and SHA-256 manifest](audit_validation.json) cover the snapshot, analysis code, tests and notebooks.

Paths below are relative to `Datasets/processed/`. Notebook 14 supersedes the earlier IF exports. Notebook 15 prepares the frontiers. Notebook 16 adds flags to eligible locations and D, preserving earlier ranks. Source aliases and exact fields are in the [contract](data_contracts.md).

| Authoritative source | Rows × columns | Decimal MB | Decision |
|---|---:|---:|---|
| isolation_forest_audit/final_adaptive_parent_anomalies.parquet | 28,202 × 101 | 7.42 | All measured parents including 13,540 below Low |
| isolation_forest_audit/final_measured_child_anomalies.parquet | 57,105 × 68 | 9.90 | Child keys, administrative attribution, clipped polygons, D and E membership |
| investigation_tags_v1/parents_v1.parquet | 14,662 × 138 | 6.22 | Optional eligible overlay by quadkey |
| investigation_tags_v1/hotspots_v1.parquet | 213 × 98 | 0.31 | Primary D metrics and flags |
| dbscan_hotspots/hdbscan_experiment/hdbscan_hotspot_footprints.parquet | 146 × 68 | 0.32 | Authoritative within exploratory E only |

Use E parent probabilities from `hdbscan_adaptive_parents.parquet`, E anomaly shares from `hotspot_statistics_replayed.csv` filtered by method, D persistence from `parent_aware_persistence.csv` and sensitivity tables for each method. D uses 3 km and five distinct parents. E uses minimum cluster size 10, minimum samples 3 and EOM. A is the fixed baseline. B and C are resolution comparisons. IF-A supplies the 5% screening flag, IF-C supplies context and IF-B stays experimental.

Exclude raw global tiles, raster pixels, joblib models, duplicate CSV mirrors, early resolution flags, IF-B, intermediate labels, alternative budgets, nested child lists, repeated tag text and raw geometry copies from initial transfer. Preserve them for reproducibility. Build tag explanations from configuration and values. Never join on row order.

## Reconciliation

| Selection | Units | Tests | Measured km² | Known estimated residents | Unknown units |
|---|---:|---:|---:|---:|---:|
| All parents | 28,202 | 606,253 | 15,598.25 | 102,990,006 | 101 |
| Eligible parents | 14,662 | 564,117 | 10,655.83 | 92,948,780 | 2 |
| D | 213 | 193,028 | 3,251.90 | 29,366,114 | 0 |
| E | 146 | 218,231 | 4,022.85 | 31,428,659 | 0 |

Each row reconciles to its assigned children. Never sum these rows. Of 57,105 children, 39,044 inherit eligible status. D contains 12,006 and E contains 14,824, with 11,212 shared. Exact polygon equality held for all eligible parent, D and E unions against clipped child geometries. All checked geospatial layers use EPSG:4326. The global WKT has no embedded CRS declaration.

- Reliability counts are 13,540 Very low, 5,266 Low, 7,722 Moderate and 1,674 Higher. The final Low+ rule is five tests and device upper bound three. Earlier Moderate+ aggregation retains finer units at 20 tests and five devices. A child's own threshold flag cannot determine parent eligibility.
- Profiles comprise 6,559 Lower and 8,103 Higher. IF-A flags 734 locations including 291 adverse, 329 favourable and 114 mixed. Exactly 86 adverse parents have zero D and E fractions. The two eligible parents lacking population also lack IF-C percentiles. Ineligible false flags in the full audit table are placeholders. Suppress model fields through the optional eligible join.
- Tag unions contain 5,686 parents and 191 D hotspots. In order of multi-metric, single extreme, exposure, concentration, anomaly and verification, counts are 2,953 / 1,351 / 1,336 / 2,060 / 86 / 2,904 and 40 / 20 / 54 / 165 / 20 / 66. The anomaly tag means isolation for parents and adverse concentration for D.
- Tagging validation has 20 passes. Parent and D sensitivity contain 21 and 18 rows including dependent flags, with complete parameter grids. Pareto overlap has 18 and 24 rows. Replayed intersections and all frontier ID sets agree, including 133 raw parents and 53 raw D hotspots. The two missing exposures remain outside population-based comparisons.
- The IF audit records 61 passes and four cautions covering historical metric naming, missing-density rates, forest stability and observational limits. The two missing-density cases cannot support a general rate. Retain the Jhal Magsi child-removal warning. The D grid and comparison DBCV samples differ. Display their protocol labels with any scores.

## Risks and gaps

Eleven parents contribute to multiple D clusters and 275 cross district assignments. Of 20 hotspots flagged for adverse share, 19 have fewer than ten contributors. A total of 128 D hotspots carry the under-ten warning. Keep the historical under-20 denominator diagnostic separate. Exactly 161 children lack population. Valid raster coverage varies, so show coverage alongside totals. One district pair overlaps by about 7.52 m². Use the boundary union for national area.

No dedicated web summary, delivery manifest or full adaptive-cell layer exists. Generate summaries during packaging. Complete quadkey rectangles are optional inspection outlines only. Source vintage for the supplied ADM2 file and rights for public republication need confirmation. No independent subscriber, tower, outage or service-failure labels exist. Results describe a geographically uneven sample. The K-Means silhouette of 0.290 supports cautious interpretation of profiles.

See [aggregation](aggregation_rules.md), [page requirements](dashboard_data_requirements.md), [storage](storage_strategy.md) and [Stage 2 decisions](frontend_implementation_plan.md).
