# PakConnect

PakConnect maps mobile network performance across Pakistan for **Q1 2025**. It combines Ookla speed tests, WorldPop resident estimates and geoBoundaries administrative boundaries to identify places worth investigating. Each analysed area and hotspot can carry several tags explaining why it merits review.

The [final notebook](notebooks/16_investigation_tagging.ipynb) contains the findings, maps, sensitivity analysis and validation results. The React and TypeScript app opens with a choice between the six dashboard views and a six-slide presentation. Both use the verified local snapshot. See the [browser audit](frontend/STAGE_11.md) and [project status](PROJECT_STATUS.md).

## Explore the dashboard

With Node.js 24 and the [verified export](dashboard_export/README.md) in `dashboard_export/2025Q1-v1/`, start the dashboard from the repository root. Existing exports can be viewed without rerunning the notebooks.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open the local address printed by Vite. See [frontend instructions](frontend/README.md) for production checks. [Open PakConnect on GitHub Pages](https://abrahmank06.github.io/Geospatial-Telecom-Network-Intelligence/).

| Page | Question | Preview |
| --- | --- | --- |
| [Home](frontend/screenshots/landing.png) | Where should I start? | [Mobile view](frontend/screenshots/landing-mobile.png) |
| Project Presentation | What did we study and how? | [Opening slide](frontend/screenshots/presentation.png) |
| Overview | How much of Pakistan do the measurements represent? | [National summary](frontend/screenshots/desktop.png) |
| Network Explorer | How do download, upload and delay vary by district? | [Map and distributions](frontend/screenshots/explorer.png) |
| Performance Hotspots | Where do lower-performing measurements cluster? | [Measured tiles](frontend/screenshots/hotspot-tiles.png) |
| Unusual Performance | Which areas stand out from the national sample? | [Anomaly comparison](frontend/screenshots/unusual.png) |
| Investment Opportunities | Where should teams assess network upgrades? | [Shortlist and matrix](frontend/screenshots/investigations.png) |
| Model Selection & Limitations | Why did we choose these methods? | [Hotspot comparison](frontend/screenshots/model-comparison.png) |

### Reading the map

Each blue square in a selected hotspot represents one original **measured tile**. An **analysed area** is an adaptive unit with enough measurements for modelling. It can contain one or several tiles. A **performance hotspot** groups nearby lower-performing tiles. Only part of an analysed area may fall inside it.

For example, D-028 includes 250 tiles from 74 distinct analysed areas. Toggle tile boundaries or hover over a square to inspect its tile ID, area ID and test count. The same information is available under Technical evidence. White gaps are outside that hotspot's footprint.

### Architecture

```mermaid
flowchart TD
  A[Ookla mobile tiles] --> D[Pakistan filtering and spatial integration]
  B[WorldPop population grid] --> D
  C[Administrative boundaries] --> D
  D --> E[Adaptive areas and confidence checks]
  E --> F[Network profiles and hotspot detection]
  E --> G[Unusual performance screening]
  F --> H[Investigation tags and trade-offs]
  G --> H
  H --> I[Validated snapshot and manifest]
  I --> J[React and TypeScript dashboard]
  J --> K[MapLibre maps and interactive charts]
  J --> L[Investment screening and filtered CSV]
```

The [export contract](dashboard_export/data_contracts.md) defines the inputs. The app loads files on demand using relative URLs and hash routes. Filtering preserves the national reference groups, fitted models and saved labels.

### Investment screening

The dashboard screens for severity of at least 75 out of 100, population in the national top quarter of the relevant group, and no verification flag. Primary hotspots require at least ten distinct contributing areas. Individual areas require Moderate or Higher confidence. Smaller populations meeting the other conditions appear under Targeted improvements.

| Q1 2025 shortlist | Candidates | Estimated residents in measured footprints |
| --- | ---: | ---: |
| Primary hotspots | 7 | 1,067,189 |
| Individual analysed areas | 187 | 2,690,117 |

The two groups overlap. Keep their totals separate. These candidates merit local assessment of costs, capacity and demand. The measurements alone cannot establish financial returns.

## Results at a glance

The Pakistan extract contains **606,253 tests across 57,105 measured zoom-16 tiles**. Adaptive aggregation preserves local detail where observations are sufficient and pools sparse measurements. The final modelling sample represents 39,044 original measured tiles.

| Q1 2025 result | Adaptive areas | Primary hotspots |
| --- | ---: | ---: |
| Units analysed | 14,662 | 213 |
| At least one investigation tag | 5,686 (38.78%) | 191 (89.67%) |
| Measured area with at least one tag | 4,704.54 km² | 3,111.85 km² |
| Estimated residents in those footprints | 31.84 million | 28.44 million |

Each column counts measured tiles once within its own union. **The columns overlap geographically.** Adding them together would double-count coverage. Estimated residents describe people living within measured footprints. Subscriber counts and confirmed network faults cannot be inferred from these data.

## Reproduce the analysis locally

Use Python 3.12 and run the following PowerShell commands from the repository root. The reference environment used Python 3.12.7. Most dependencies in [requirements.txt](requirements.txt) are unpinned, so results can vary across installations.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
New-Item -ItemType Directory -Force Datasets
```

### Supply the inputs

Git excludes `Datasets/`, including generated outputs. Place these four files directly inside it before running the notebooks. Use the original Q1 2025 inputs to reproduce the reported counts.

| File | Purpose |
| --- | --- |
| `2025-01-01_performance_mobile_tiles.parquet` | Ookla quarterly mobile performance tiles, tests and devices |
| `geoBoundaries-PAK-ADM2.geojson` | District boundaries for Pakistan filtering, district assignment and maps |
| `geoBoundaries-PAK-ADM1.geojson` | Provincial outlines for national maps |
| `pak_pop_2025_CN_100m_R2024B_v1.tif` | WorldPop 2025 constrained population estimates, people per raster cell |

The district file must include `shapeID`, `shapeName` and `ADM1_NAME`. Keep quadkeys as strings when reading CSV exports.

### Build the inputs for analysis

The first two notebooks resolve `Datasets/` relative to the kernel's working directory. Run them from the repository root with the active environment. This command executes each notebook in memory and writes the data exports without replacing the saved notebook outputs.

```powershell
python -c "import nbformat, nbclient; nbclient.NotebookClient(nbformat.read('notebooks/DatasetInspection.ipynb', as_version=4), timeout=None, kernel_name='python3').execute()"
python -c "import nbformat, nbclient; nbclient.NotebookClient(nbformat.read('notebooks/PakistanReliabilityAnalysis.ipynb', as_version=4), timeout=None, kernel_name='python3').execute()"
```

[Dataset inspection](notebooks/DatasetInspection.ipynb) filters the global file to Pakistan, validates geometry and tile keys, converts Kbps to Mbps and exports `Datasets/ookla_pakistan.parquet`. [Reliability analysis](notebooks/PakistanReliabilityAnalysis.ipynb) examines tests, devices and candidate thresholds.

Build both spatial resolutions. The separate zoom-15 directory keeps the zoom-16 master available for tracing original measurements.

```powershell
python -m src.spatial_integration --zoom 16
python -m src.spatial_integration --zoom 15 --output Datasets/processed/zoom15_eda
python -m jupyter lab
```

### Execute the notebooks in order

Select the virtual environment's Python kernel and run each notebook from top to bottom. Both notebooks numbered 04 are part of the workflow. Notebook 03 reuses the zoom-16 master when available. Rebuild both resolutions after changing inputs.

| Notebook | What it produces or checks |
| --- | --- |
| [03 · Spatial integration](notebooks/03_spatial_integration.ipynb) | District assignments, Pakistan-clipped area, WorldPop estimates and integration checks |
| [04 · Fixed zoom-15 EDA](notebooks/04_eda.ipynb) | Performance distributions, district comparisons and measurement coverage |
| [04 · Adaptive aggregation](notebooks/04_adaptive_aggregation.ipynb) | Disjoint zoom-16, 15 and 14 units and resolution comparisons |
| [05 · Sampling bias](notebooks/05_adaptive_sampling_bias.ipynb) | Adaptive unit export, district and density representation, reliability sensitivity |
| [06 · Population representation](notebooks/06_population_representation.ipynb) | Population inside qualifying measured footprints |
| [07 · Feature preparation](notebooks/07_adaptive_feature_preparation.ipynb) | Missing values, skew, correlations, outliers and transformations |
| [08 · K-Means](notebooks/08_kmeans_network_profiles.ipynb) | Two performance profiles, saved preprocessing and model, fixed-resolution comparison |
| [09 · DBSCAN](notebooks/09_dbscan_hotspots.ipynb) and [10 · Resolution experiments](notebooks/10_dbscan_resolution_experiments.ipynb) | Fixed zoom-15 baseline A, adaptive centroids B and measured children C |
| [11 · Parent-aware DBSCAN](notebooks/11_parent_aware_dbscan.ipynb) | Primary Experiment D hotspots and measured footprints |
| [12 · HDBSCAN](notebooks/12_hdbscan_hotspots.ipynb) | Experiment E, a variable-density comparison |
| [13 · Isolation Forest](notebooks/13_isolation_forest_anomalies.ipynb) and [14 · Final audit](notebooks/14_isolation_forest_final_audit.ipynb) | Anomaly evidence, robustness checks and final parent and child assignments |
| [15 · Investigation exploration](notebooks/15_investigation_priority_exploration.ipynb) | Separate area and hotspot datasets, severity comparisons and Pareto frontiers |
| [16 · Investigation tagging](notebooks/16_investigation_tagging.ipynb) | Multi-label exports, tag overlap, sensitivity, case studies, maps and validation |

## How the analysis works

A **child** is an original measured zoom-16 tile. An **adaptive parent** is a modelling unit containing one or more children. A **hotspot** groups spatially related children and can contain only part of a parent. Coarse footprints can be disconnected because they include only assigned measured children.

### Reliability and aggregation

The highest level satisfying both conditions wins. The device upper bound sums child device counts, so a device observed in multiple tiles can contribute more than once.

| Reliability | Minimum tests | Minimum device upper bound |
| --- | ---: | ---: |
| Higher | 50 | 10 |
| Moderate | 20 | 5 |
| Low | 5 | 3 |

Units with fewer than five tests **or** a device upper bound below three receive the Very low label.

The [aggregation algorithm](src/spatial_adaptive.py) keeps units meeting **Moderate or higher** at zoom 16, then repeats at zoom 15 for unassigned children. Remaining children form zoom-14 units. The final modelling sample uses **Low or higher** after aggregation. Descriptive analysis retains all measured units. This distinction explains why early resolution comparisons and the final modelling sample have different qualifying counts.

### Models and interpretation

- **K-Means** uses download, upload and latency. It applies `log1p` to download and latency and standardizes the features. The adaptive sample contains 6,559 Lower Network Performance and 8,103 Higher Network Performance areas. A silhouette score of **0.290** indicates substantial overlap between profiles.
- **Experiment D** clusters measured child centroids associated with lower-performing parents. A core neighbourhood requires at least five distinct adaptive parents within 3 km. This limits the influence of parents that contain many children. Experiment E supplies supporting spatial evidence.
- **Isolation Forest** identified 291 adverse IF-A areas. Of these, 86 had zero measured-child membership in both D and E. IF-C supplies contextual evidence. The models share underlying measurements, so their outputs are related.
- **Pareto frontiers** show trade-offs between poor performance and population exposure. Membership is a separate filter. Tag counts describe overlap and carry no priority weights.

### Investigation tags

Performance ranks increase as speeds fall or latency rises. Analysed areas use the full Low+ sample as their reference. Hotspots use the 213 sets of hotspot median performance measurements. P75 and P95 refer to relative percentiles within these groups.

| Tag | Analysed area rule | Hotspot rule |
| --- | --- | --- |
| Multi-metric underperformance | At least two metrics at or above P75 | Same rule using hotspot ranks |
| Single-metric extreme | Exactly one metric at or above P95 | Same rule using hotspot ranks |
| High population exposure | Lower profile and known population at or above P75 | Known population at or above P75 |
| Spatially concentrated underperformance | At least one measured child in a D hotspot with concentration ratio above 1 | Parent-based concentration ratio above 1 |
| Isolated adverse anomaly | IF-A adverse and zero D and E membership | Inapplicable |
| Adverse anomaly concentration | Inapplicable | Adverse share at or above P75 among positive shares, 20% this quarter |
| Measurement verification required | Low reliability plus a lower profile, multi-metric tag, any extreme metric or adverse IF-A flag | Over half of contributing parents have Low reliability |

The auxiliary `any_extreme` field includes cases with several extreme metrics. Two analysed areas have unknown population and retain nullable exposure flags. For the 128 hotspots with fewer than ten contributing parents, inspect the numerator and denominator together. Sparse testing can affect anomaly rates. Areas without sufficient observations remain unassessed.

## Find and use the outputs

All paths below are relative to `Datasets/processed/`.

| Path | Contents |
| --- | --- |
| `pakistan_telecom.parquet` and `zoom15_eda/pakistan_telecom.parquet` | Zoom-16 master and fixed zoom-15 comparison |
| `adaptive_sampling/` | `adaptive_units.parquet`, representation tables, K-Means assignments, model and preprocessing |
| `dbscan_hotspots/` | Spatial experiments, hotspot membership and footprints |
| `isolation_forest/` and `isolation_forest_audit/` | Anomaly models, audited assignments and robustness results |
| `investigation_exploration/` | Analytical datasets, interactive plots, distributions and frontier candidates |
| `investigation_tags_v1/` | `parents_v1.parquet`, `hotspots_v1.parquet`, `tag_config.json`, summary CSVs, `figures/` and validation records |

For example, run this from the repository root after notebook 16 to find areas with both high exposure and multi-metric underperformance. Change `AND` to `OR` to match either flag.

```python
import geopandas as gpd
from src.investigation_tags import OUT, select

parents = gpd.read_parquet(OUT / "parents_v1.parquet")
mask = select(parents, ["high_exposure", "multi_metric"], "AND")
print(parents.loc[mask, ["quadkey", "district_name", "population", "tag_names"]].head())
```

Use `tag_triggers_json` for the evidence behind each flag and `qualifying_hotspots_json` for partial parent membership. National map markers can represent individual areas or groups of nearby areas. Local polygons show measured footprints.

## Verification

Run the algorithm tests from the repository root.

```powershell
python -m unittest discover -s tests
```

The [test suite](tests/) covers parent-aware DBSCAN, HDBSCAN and Isolation Forest. Notebook 16 also writes `investigation_tags_v1/validation.json` and `protected_sha256.json`. The reference run passed 20 checks, including child uniqueness, area and population conservation, percentile ties, AND/OR filtering, export read-back and protected file integrity. It records warnings for small hotspot samples and the sensitivity of the Jhal Magsi case to removing one measured child.
