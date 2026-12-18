# Stage 2 implementation proposal

## Decisions before packaging

1. Approve a static 2025Q1 v1 release, compressed same-origin JSON and district GeoJSON with a local neutral background. Confirm publication permissions, attribution, deployment host and whether CSV downloads can be public.
2. Approve dominant district for parent counts and assigned child district for measured coverage. Keep D primary, E exploratory and IF-C contextual. Confirm the distinct under-ten warning and the two national denominator methods.
3. Confirm target browsers, representative low-memory devices and network conditions for acceptance tests. Decide whether a licensed contextual basemap is needed.

## Proposed sequence

1. Freeze inputs using the audit manifest. Generate versioned projections outside analytical directories. Validate keys, references, nulls, bounding boxes, thresholds and exact union totals. Generate an immutable release index with per-file size and hash. Publish only after a full read-back.
2. Establish React, TypeScript and Vite with Tailwind CSS and shadcn/ui. Derive types and runtime checks from the proposed contracts. Keep shareable filter state in Zustand. Keep large row arrays and indexed lookups outside component state.
3. Build National Overview and Network Explorer first. Use MapLibre GL JS for point and polygon layers, Apache ECharts for distributions and TanStack Table for sortable comparisons. Test national loading, zoom transitions, cross-district selection and keyboard access.
4. Add D/E intelligence and anomaly evidence. Test D-002 (six adverse parents of seven), D-011 and D-185 (exposure), Jhal Magsi (child-removal sensitivity), missing IF-C and inactive model filters. Verify that changing map zoom never changes denominators.
5. Add the Investigation Centre, CSV exports and methodology. Compare every tag frequency, intersection and Pareto set against notebook 16. Test AND/OR and nullable flags. Include accessible text alternatives for maps and charts.
6. Profile transfer, parse time, peak heap, filtering latency, zoom responsiveness and failed chunk recovery on the target devices. Consider deck.gl only for measured rendering bottlenecks, DuckDB-Wasm for expensive repeated queries and PMTiles for excessive geometry requests. Validate the deployed compression and cache headers.

## Visual constraints

Use Porcelain & Ultramarine, Geist Sans for interface text and IBM Plex Mono for numerical values. Background `#EDEEF2`, panels `#FFFFFF`, accent `#304DB5`, primary text `#202638`, borders `#D1D5DF`, secondary data `#7F9DB4`, underperformance `#BD5B43` and secondary text `#6E778B`. Separate analytical scales from interface tokens. Check contrast and provide shape, pattern or text cues alongside colour.

Use a light-first interface, compact collapsible navigation, asymmetric analytical panels, medium-high density, thin borders and 4–6 px corners. Avoid gradients, glassmorphism and decorative glow. Stage 1 contains no interface implementation.
