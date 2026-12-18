# Frontend contract dictionary - 2025Q1 v1

All IDs scoped to immutable 2025Q1 v1. GeoJSON geometry at feature.geometry, other fields at properties. Null allowed only where declared. allowed=null means unrestricted within stated type and units.

Each heading names a logical dataset. A physical release can bundle small tables. JSON records are arrays of objects. GeoJSON stores the named geometry in feature.geometry and keys in properties. Serialize finite numbers, preserve IDs as strings and use explicit null. Keep precision through comparisons. The shipped booleans determine membership even when rounded values look tied.

The all-parent row controls eligibility. A missing evidence row means unclassified. A missing anomaly_type on an eligible row means unflagged. IF-A non-adverse means flagged and either mixed or favourable. Null population or Pareto means unavailable. Zero is observed. A missing hotspot ID means no assignment. An absent case means untested. Device upper bounds can include repeat devices. Residents are modelled exposure. Lower performance is relative. Centroids indicate locations, and only clipped child footprints represent measured coverage.

Tag-prefixed adverse ranks use the grain-specific reference. Both severity fields retain the original parent reference, including when applied to D medians. Raw Pareto minimises download and upload and maximises latency and exposure. Mean and maximum variants maximise the respective severity and exposure. D adds a five-objective variant maximising concentration. Match tag_config.json entries by column. Qualifying metrics come from the three ranks at 75, extremes at 95. Preserve the parent lower-profile requirement, D positive-share P75, strict ratio and verification inequalities. Use [aggregation rules](aggregation_rules.md) for derived views.

## Sources

- parent - `Datasets/processed/isolation_forest_audit/final_adaptive_parent_anomalies.parquet`
- child - `Datasets/processed/isolation_forest_audit/final_measured_child_anomalies.parquet`
- eligible - `Datasets/processed/investigation_tags_v1/parents_v1.parquet`
- primary - `Datasets/processed/investigation_tags_v1/hotspots_v1.parquet`
- exploratory - `Datasets/processed/dbscan_hotspots/hdbscan_experiment/hdbscan_hotspot_footprints.parquet`
- district - `Datasets/geoBoundaries-PAK-ADM2.geojson`
- region - `Datasets/geoBoundaries-PAK-ADM1.geojson`
- stability - `Datasets/processed/dbscan_hotspots/parent_aware/parent_aware_persistence.csv`
- replay - `Datasets/processed/isolation_forest_audit/hotspot_statistics_replayed.csv`
- cases - `Datasets/processed/isolation_forest_audit/isolated_case_audit.csv`
- context - `Datasets/processed/dbscan_hotspots/hdbscan_experiment/hdbscan_adaptive_parents.parquet`
- config - `Datasets/processed/investigation_tags_v1/tag_config.json`
- D - `Datasets/processed/dbscan_hotspots/parent_aware/parent_aware_metadata.json`
- E - `Datasets/processed/dbscan_hotspots/hdbscan_experiment/hdbscan_selected_configuration.json`
- IF - `Datasets/processed/isolation_forest_audit/final_isolation_forest_configuration.json`
- audit - `dashboard_planning/audit_validation.json`
- profiles - `notebooks/08_kmeans_network_profiles.ipynb`
- frontiers - `Datasets/processed/investigation_exploration/pareto_frontier_sizes.csv`
- D_sensitivity - `Datasets/processed/dbscan_hotspots/parent_aware/parent_aware_sensitivity.csv`
- E_sensitivity - `Datasets/processed/dbscan_hotspots/hdbscan_experiment/hdbscan_sensitivity.csv`

## units

All measured adaptive locations. JSON records. Primary key quadkey.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| quadkey | string | no | none | parent.quadkey | copy | detail only | as typed |
| centroid_lon | number | no | WGS84 degrees | parent.centroid_lon | copy | location indicator only | as typed |
| centroid_lat | number | no | WGS84 degrees | parent.centroid_lat | copy | location indicator only | as typed |
| zoom_level | integer | no | none | parent.zoom_level | copy | detail only | [14, 15, 16] |
| district_id | string | no | none | parent.district_id | copy | detail only | districts.shapeID |
| observation_reliability | string | no | none | parent.observation_reliability | copy | detail only | ['Higher', 'Low', 'Moderate', 'Very low'] |
| meets_modelling_threshold | boolean | no | none | parent.meets_modelling_threshold | copy | count distinct true IDs | as typed |
| tests | integer | no | count | parent.tests | copy | distinct child sum | as typed |
| devices_lower_bound | integer | no | count | parent.devices_lower_bound | copy | detail only | as typed |
| devices_upper_bound | integer | no | count | parent.devices_upper_bound | copy | detail only | as typed |
| measured_child_tiles | integer | no | count | parent.measured_child_tiles | copy | detail only | as typed |
| population | number | yes | estimated residents | parent.population | copy | distinct child sum | as typed |
| population_density | number | yes | residents/kmÂ² | parent.population_density | copy | detail only | as typed |
| pakistan_area_km2 | number | no | kmÂ² | parent.pakistan_area_km2 | copy | distinct child sum | as typed |
| population_valid_area_fraction | number | no | fraction of footprint | parent.population_valid_area_fraction | copy | detail only | as typed |
| avg_d_mbps | number | no | Mbps | parent.avg_d_mbps | copy | detail only | as typed |
| avg_u_mbps | number | no | Mbps | parent.avg_u_mbps | copy | detail only | as typed |
| avg_lat_ms | number | no | ms | parent.avg_lat_ms | copy | detail only | as typed |
| network_profile | string | yes | none | parent.network_profile | copy | detail only | ['Higher Network Performance', 'Lower Network Performance'] |

## children

Measured tile ledger and membership bridge. JSON records. Primary key source_quadkey.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| source_quadkey | string | no | none | child.source_quadkey | copy | detail only | as typed |
| adaptive_key | string | no | none | child.adaptive_key | copy | detail only | units.quadkey |
| district_id | string | no | none | child.district_id | copy | detail only | districts.shapeID |
| d_hotspot_id | string | yes | none | child.d_hotspot_id | copy | detail only | primary.hotspot_id |
| e_hotspot_id | string | yes | none | child.e_hotspot_id | copy | detail only | exploratory.hotspot_id |
| parent_aware_status | string | no | none | child.parent_aware_status | copy | detail only | ['Border', 'Core', 'Higher-performing qualifying child', 'Insufficient measurement evidence', 'Noise'] |
| parent_support | integer | yes | count | child.parent_support | copy | detail only | as typed |
| tests | integer | no | count | child.tests | copy | distinct child sum | as typed |
| devices | integer | no | count | child.devices | copy | detail only | as typed |
| population | number | yes | estimated residents | child.population | copy | distinct child sum | as typed |
| pakistan_area_km2 | number | no | kmÂ² | child.pakistan_area_km2 | copy | distinct child sum | as typed |
| population_valid_area_fraction | number | no | fraction of footprint | child.population_valid_area_fraction | copy | detail only | as typed |
| avg_d_mbps | number | no | Mbps | child.avg_d_mbps | copy | detail only | as typed |
| avg_u_mbps | number | no | Mbps | child.avg_u_mbps | copy | detail only | as typed |
| avg_lat_ms | integer | no | ms | child.avg_lat_ms | copy | detail only | as typed |
| centroid_lon | number | no | WGS84 degrees | child.centroid_lon | copy | location indicator only | as typed |
| centroid_lat | number | no | WGS84 degrees | child.centroid_lat | copy | location indicator only | as typed |

## evidence

Eligible location evidence. JSON records. Primary key quadkey.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| quadkey | string | no | none | eligible.quadkey | copy | detail only | units.quadkey |
| ifa_anomaly_score | number | no | model score | eligible.ifa_anomaly_score | copy | detail only | as typed |
| ifa_percentile | number | no | 0..100 | eligible.ifa_percentile | copy | detail only | as typed |
| anomaly_flag | boolean | no | none | eligible.anomaly_flag | copy | count distinct true IDs | as typed |
| adverse_anomaly | boolean | no | none | eligible.adverse_anomaly | copy | count distinct true IDs | as typed |
| anomaly_type | string | yes | none | eligible.anomaly_type | copy | detail only | ['Adverse', 'Favourable', 'Mixed'] |
| ifc_percentile | number | yes | 0..100 | eligible.ifc_percentile | copy | detail only | as typed |
| ifc_contextual_adverse | boolean | yes | none | eligible.ifc_contextual_adverse | copy | count distinct true IDs | as typed |
| ifc_direction | string | yes | none | eligible.ifc_direction | copy | detail only | ['Adverse', 'Ambiguous or context-dominated', 'Favourable', 'Mixed'] |
| eligible_neighbours_3km | integer | no | count | eligible.eligible_neighbours_3km | copy | detail only | as typed |
| nearest_d_child_km | number | no | km | eligible.nearest_d_child_km | copy | detail only | as typed |
| nearest_d_measured_footprint_gap_km | number | no | km | eligible.nearest_d_measured_footprint_gap_km | copy | detail only | as typed |
| d_member_child_fraction | number | no | 0..1 | eligible.d_member_child_fraction | copy | detail only | as typed |
| e_member_child_fraction | number | no | 0..1 | eligible.e_member_child_fraction | copy | detail only | as typed |
| maximum_d_ratio | number | yes | multiple | eligible.maximum_d_ratio | copy | detail only | as typed |
| tag_isolated | boolean | no | none | eligible.tag_isolated | copy | count distinct true IDs | as typed |
| tag_multi_metric | boolean | no | none | eligible.tag_multi_metric | copy | count distinct true IDs | as typed |
| tag_single_extreme | boolean | no | none | eligible.tag_single_extreme | copy | count distinct true IDs | as typed |
| tag_high_exposure | boolean | yes | none | eligible.tag_high_exposure | copy | count distinct true IDs | as typed |
| tag_concentrated | boolean | no | none | eligible.tag_concentrated | copy | count distinct true IDs | as typed |
| tag_verify | boolean | no | none | eligible.tag_verify | copy | count distinct true IDs | as typed |
| any_extreme | boolean | no | none | eligible.any_extreme | copy | count distinct true IDs | as typed |
| tag_download_adverse_percentile | number | no | 0..100 | eligible.tag_download_adverse_percentile | copy; reference 14662 eligible parents | detail only | as typed |
| tag_upload_adverse_percentile | number | no | 0..100 | eligible.tag_upload_adverse_percentile | copy; reference 14662 eligible parents | detail only | as typed |
| tag_latency_adverse_percentile | number | no | 0..100 | eligible.tag_latency_adverse_percentile | copy; reference 14662 eligible parents | detail only | as typed |
| severity_mean | number | no | 0..100 | eligible.severity_mean | copy | detail only | as typed |
| severity_max | number | no | 0..100 | eligible.severity_max | copy | detail only | as typed |
| pareto_raw | boolean | yes | none | eligible.pareto_raw | copy | count distinct true IDs | as typed |
| pareto_mean | boolean | yes | none | eligible.pareto_mean | copy | count distinct true IDs | as typed |
| pareto_max | boolean | yes | none | eligible.pareto_max | copy | count distinct true IDs | as typed |

## primary

D hotspot evidence. JSON records. Primary key hotspot_id.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| hotspot_id | string | no | none | primary.hotspot_id | copy | detail only | as typed |
| centroid_lon | number | no | WGS84 degrees | primary.centroid_lon | copy | location indicator only | as typed |
| centroid_lat | number | no | WGS84 degrees | primary.centroid_lat | copy | location indicator only | as typed |
| distinct_parents | integer | no | count | primary.distinct_parents | copy | detail only | as typed |
| original_measured_tiles | integer | no | count | primary.original_measured_tiles | copy | detail only | as typed |
| population | number | no | estimated residents | primary.population | copy | distinct child sum | as typed |
| measured_area_km2 | number | no | kmÂ² | primary.measured_area_km2 | copy | distinct child sum | as typed |
| core_children | integer | no | count | primary.core_children | copy | detail only | as typed |
| parent_concentration_ratio | number | no | multiple | primary.parent_concentration_ratio | copy | detail only | as typed |
| child_concentration_ratio | number | no | multiple | primary.child_concentration_ratio | copy | detail only | as typed |
| median_parent_avg_d_mbps | number | no | Mbps | primary.median_parent_avg_d_mbps | copy | detail only | as typed |
| median_parent_avg_u_mbps | number | no | Mbps | primary.median_parent_avg_u_mbps | copy | detail only | as typed |
| median_parent_avg_lat_ms | number | no | ms | primary.median_parent_avg_lat_ms | copy | detail only | as typed |
| adverse_parents | integer | no | count | primary.adverse_parents | copy | detail only | as typed |
| adverse_pct | number | no | 0..100 | primary.adverse_pct | copy | detail only | as typed |
| median_anomaly_percentile | number | no | 0..100 | primary.median_anomaly_percentile | copy | detail only | as typed |
| max_anomaly_percentile | number | no | 0..100 | primary.max_anomaly_percentile | copy | detail only | as typed |
| distinct_parents_low | integer | no | count | primary.distinct_parents_low | copy | detail only | as typed |
| distinct_parents_moderate | integer | no | count | primary.distinct_parents_moderate | copy | detail only | as typed |
| distinct_parents_higher | integer | no | count | primary.distinct_parents_higher | copy | detail only | as typed |
| low_share | number | no | 0..1 | primary.low_share | copy | detail only | as typed |
| support_warning_lt10 | boolean | no | none | primary.support_warning_lt10 | copy | count distinct true IDs | as typed |
| tag_adverse_concentration | boolean | no | none | primary.tag_adverse_concentration | copy | count distinct true IDs | as typed |
| pareto_concentration | boolean | no | none | primary.pareto_concentration | copy | count distinct true IDs | as typed |
| hdbscan_overlap_children | number | no | count | primary.hdbscan_overlap_children | copy | detail only | as typed |
| tag_multi_metric | boolean | no | none | primary.tag_multi_metric | copy | count distinct true IDs | as typed |
| tag_single_extreme | boolean | no | none | primary.tag_single_extreme | copy | count distinct true IDs | as typed |
| tag_high_exposure | boolean | no | none | primary.tag_high_exposure | copy | count distinct true IDs | as typed |
| tag_concentrated | boolean | no | none | primary.tag_concentrated | copy | count distinct true IDs | as typed |
| tag_verify | boolean | no | none | primary.tag_verify | copy | count distinct true IDs | as typed |
| any_extreme | boolean | no | none | primary.any_extreme | copy | count distinct true IDs | as typed |
| tag_download_adverse_percentile | number | no | 0..100 | primary.tag_download_adverse_percentile | copy; reference 213 D medians | detail only | as typed |
| tag_upload_adverse_percentile | number | no | 0..100 | primary.tag_upload_adverse_percentile | copy; reference 213 D medians | detail only | as typed |
| tag_latency_adverse_percentile | number | no | 0..100 | primary.tag_latency_adverse_percentile | copy; reference 213 D medians | detail only | as typed |
| severity_mean | number | no | 0..100 | primary.severity_mean | copy | detail only | as typed |
| severity_max | number | no | 0..100 | primary.severity_max | copy | detail only | as typed |
| pareto_raw | boolean | no | none | primary.pareto_raw | copy | count distinct true IDs | as typed |
| pareto_mean | boolean | no | none | primary.pareto_mean | copy | count distinct true IDs | as typed |
| pareto_max | boolean | no | none | primary.pareto_max | copy | count distinct true IDs | as typed |

## exploratory

E hotspot evidence. JSON records. Primary key hotspot_id.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| hotspot_id | string | no | none | exploratory.hotspot_id | copy | detail only | as typed |
| centroid_lon | number | no | WGS84 degrees | exploratory.centroid_lon | copy | location indicator only | as typed |
| centroid_lat | number | no | WGS84 degrees | exploratory.centroid_lat | copy | location indicator only | as typed |
| distinct_adaptive_parents | integer | no | count | exploratory.distinct_adaptive_parents | copy | detail only | as typed |
| original_measured_tiles | integer | no | count | exploratory.original_measured_tiles | copy | detail only | as typed |
| population | number | no | estimated residents | exploratory.population | copy | distinct child sum | as typed |
| measured_area_km2 | number | no | kmÂ² | exploratory.measured_area_km2 | copy | distinct child sum | as typed |
| parent_concentration_ratio | number | no | multiple | exploratory.parent_concentration_ratio | copy | detail only | as typed |
| child_concentration_ratio | number | no | multiple | exploratory.child_concentration_ratio | copy | detail only | as typed |
| parent_median_avg_d_mbps | number | no | Mbps | exploratory.parent_median_avg_d_mbps | copy | detail only | as typed |
| parent_median_avg_u_mbps | number | no | Mbps | exploratory.parent_median_avg_u_mbps | copy | detail only | as typed |
| parent_median_avg_lat_ms | number | no | ms | exploratory.parent_median_avg_lat_ms | copy | detail only | as typed |
| persistence | number | no | 0..1 | exploratory.persistence | copy | detail only | as typed |
| mean_membership_probability | number | no | 0..1 | exploratory.mean_membership_probability | copy | detail only | as typed |

## e_support

Distinct E parent strength. JSON records. Primary key quadkey.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| quadkey | string | no | none | context.quadkey | copy where hotspot_id present | detail only | units.quadkey |
| hotspot_id | string | no | none | context.hotspot_id | copy where hotspot_id present | detail only | exploratory.hotspot_id |
| membership_probability | number | no | 0..1 | context.membership_probability | copy where hotspot_id present | detail only | as typed |

## e_anomaly

E adverse evidence from replay. JSON records. Primary key hotspot_id.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| hotspot_id | string | no | none | replay.hotspot_id | copy where method = E exploratory | detail only | exploratory.hotspot_id |
| adverse_parents | integer | no | count | replay.adverse_parents | copy where method = E exploratory | detail only | as typed |
| adverse_pct | number | no | 0..100 | replay.adverse_pct | copy where method = E exploratory | detail only | as typed |
| median_anomaly_percentile | number | no | 0..100 | replay.median_anomaly_percentile | copy where method = E exploratory | detail only | as typed |
| max_anomaly_percentile | number | no | 0..100 | replay.max_anomaly_percentile | copy where method = E exploratory | detail only | as typed |

## d_stability

Best membership Jaccard per alternative. JSON records. Primary key hotspot_id.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| hotspot_id | string | no | none | stability.hotspot_id | copy | detail only | primary.hotspot_id |
| A | number | no | Jaccard 0..1 | stability.A | copy | detail only | as typed |
| B | number | no | Jaccard 0..1 | stability.B | copy | detail only | as typed |
| C | number | no | Jaccard 0..1 | stability.C | copy | detail only | as typed |
| D 2.5 km / 5 parents | number | no | Jaccard 0..1 | stability.D 2.5 km / 5 parents | copy | detail only | as typed |
| D 3.5 km / 5 parents | number | no | Jaccard 0..1 | stability.D 3.5 km / 5 parents | copy | detail only | as typed |
| D 3 km / 3 parents | number | no | Jaccard 0..1 | stability.D 3 km / 3 parents | copy | detail only | as typed |
| D 3 km / 7 parents | number | no | Jaccard 0..1 | stability.D 3 km / 7 parents | copy | detail only | as typed |
| D 3 km / 10 parents | number | no | Jaccard 0..1 | stability.D 3 km / 10 parents | copy | detail only | as typed |
| D Moderate+ | number | no | Jaccard 0..1 | stability.D Moderate+ | copy | detail only | as typed |

## cases

Audited leave-one-out cases only. JSON records. Primary key quadkey.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| quadkey | string | no | none | cases.quadkey | copy | detail only | units.quadkey |
| leave_one_out_below_reporting_score | integer | no | count | cases.leave_one_out_below_reporting_score | copy | detail only | as typed |

## districts

District boundaries. GeoJSON FeatureCollection. Primary key shapeID.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| shapeID | string | no | none | district.shapeID | copy | detail only | as typed |
| shapeName | string | no | none | district.shapeName | copy | detail only | as typed |
| ADM1_ID | string | no | none | district.ADM1_ID | copy | detail only | regions.shapeID |
| geometry | geometry | no | WGS84 degrees | district.geometry | GeoJSON WGS84 longitude, latitude | detail only | ['Polygon', 'MultiPolygon'] |

## regions

Region boundaries. GeoJSON FeatureCollection. Primary key shapeID.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| shapeID | string | no | none | region.shapeID | copy | detail only | as typed |
| shapeName | string | no | none | region.shapeName | copy | detail only | as typed |
| geometry | geometry | no | WGS84 degrees | region.geometry | GeoJSON WGS84 longitude, latitude | detail only | ['Polygon', 'MultiPolygon'] |

## footprints

Exact clipped measured polygons by district. GeoJSON FeatureCollection. Primary key source_quadkey.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| source_quadkey | string | no | none | child.source_quadkey | copy | detail only | children.source_quadkey |
| pakistan_geometry | geometry | no | WGS84 degrees | child.pakistan_geometry | GeoJSON WGS84 longitude, latitude | detail only | ['Polygon', 'MultiPolygon'] |

## overview

Unfiltered KPIs per national, regional and district scope. JSON records. Primary key ['scope', 'id'].

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| scope | string | no | none | district.shapeID, region.shapeID | national, region or district | fixed scope, recompute on filter | ['national', 'region', 'district'] |
| id | string | no | none | district.shapeID, region.shapeID | PK for scope or PAK for country | fixed scope, recompute on filter | regions.shapeID or districts.shapeID by scope, PAK singleton |
| parents | integer | no | locations | parent.quadkey | distinct dominant-district units | fixed scope, recompute on filter | as typed |
| eligible | integer | no | locations | parent.meets_modelling_threshold | count true parents | fixed scope, recompute on filter | as typed |
| lower | integer | no | locations | parent.network_profile | count lower parents | fixed scope, recompute on filter | as typed |
| higher | integer | no | locations | parent.network_profile | count higher parents | fixed scope, recompute on filter | as typed |
| adverse | integer | no | locations | eligible.adverse_anomaly | count true parents | fixed scope, recompute on filter | as typed |
| primary_count | integer | no | D clusters | child.d_hotspot_id | distinct intersecting IDs | fixed scope, recompute on filter | as typed |
| measured_children | integer | no | tiles | child.source_quadkey | distinct assigned children | fixed scope, recompute on filter | as typed |
| eligible_children | integer | no | tiles | child.adaptive_key | children joined to eligible parents | fixed scope, recompute on filter | as typed |
| area | number | no | kmÂ² | child.pakistan_area_km2 | sum assigned children | fixed scope, recompute on filter | as typed |
| eligible_area | number | no | kmÂ² | child.pakistan_area_km2 | sum eligible children | fixed scope, recompute on filter | as typed |
| population | number | yes | residents | child.population | sum known children, null if none | fixed scope, recompute on filter | as typed |
| eligible_population | number | yes | residents | child.population | sum known eligible children, null if none | fixed scope, recompute on filter | as typed |
| missing_population | integer | no | tiles | child.population | count missing | fixed scope, recompute on filter | as typed |
| boundary_area | number | no | kmÂ² | district.geometry | union matching districts in EPSG:6933 | fixed scope, recompute on filter | as typed |
| national_population | number | yes | residents | D.national_population | only at national scope | fixed scope, recompute on filter | as typed |

## methodology

Long form methodology entries. JSON records. Primary key ['section', 'entry'].

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| quarter | string | no | none | config.quarter | copy | display only | ['2025Q1'] |
| section | string | no | none | section names | normalize long form | group | ['tag_definitions', 'models', 'validation', 'provenance', 'pareto', 'limitations', 'reliability'] |
| entry | string | no | none | section source identifier | tag column, model, check, file or rule ID | detail | as typed |
| description | string | no | none | see section_sources | plain text including thresholds, units and provenance | detail | as typed |

## D_sensitivity

Alternative configurations compared with D. JSON records. Primary key experiment.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| experiment | string | no | none | D_sensitivity.experiment | copy | scenario only | as typed |
| hotspots | integer | no | count | D_sensitivity.hotspots | copy | scenario only | as typed |
| child_membership_jaccard | number | no | 0..1 | D_sensitivity.child_membership_jaccard | copy | scenario only | as typed |
| footprint_jaccard | number | no | 0..1 | D_sensitivity.footprint_jaccard | copy | scenario only | as typed |

## E_sensitivity

Alternative configurations compared with E. JSON records. Primary key experiment.

| Field | Type | Nullable | Unit | Source | Transform | Aggregation | Allowed values or reference |
|---|---|---|---|---|---|---|---|
| experiment | string | no | none | E_sensitivity.experiment | copy | scenario only | as typed |
| hotspots | integer | no | count | E_sensitivity.hotspots | copy | scenario only | as typed |
| child_membership_jaccard | number | no | 0..1 | E_sensitivity.child_membership_jaccard | copy | scenario only | as typed |
| footprint_jaccard | number | no | 0..1 | E_sensitivity.footprint_jaccard | copy | scenario only | as typed |

## Methodology record sources

- tag_definitions - config.parents, config.hotspots, config.thresholds, config.operators, config.*cutoff - one row per flag with operator and thresholds in definition
- models - D, E, IF, profiles - one entry per method with fitted parameters and role
- validation - audit.checks - one row per check, include status and detail
- provenance - audit.protected_sha256 - one row per input with version and attribution
- pareto - frontiers.objectives - one row per objective set with directions
- limitations - audit.statistics - document partial raster coverage, sampling bias, small support and overlapping estimates
- reliability - src/spatial_aggregation.py - extract thresholds from aggregate_tiles and describe final Low+ selection
