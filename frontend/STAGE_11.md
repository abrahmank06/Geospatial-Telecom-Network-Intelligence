# Stage 11 · Dashboard integration and visual audit

Local production build, Q1 2025 snapshot `2025Q1-v1`, served under `/pakconnect/`. All six pages passed the browser checks after the fixes below.

## Visual and keyboard review

| Finding | Change | Result |
|---|---|---|
| At 1024 × 320 the last navigation link ended 51 pixels below the window. | Allow the desktop sidebar to scroll independently. | PASS · keyboard focus reveals the last link. |
| Long summary labels could shift adjacent values onto different baselines. | Align values at the bottom of each row above the mobile breakpoint. | PASS · paired values align across tested widths. |
| Wide investment tables lacked the keyboard scroll targets available on other pages. | Name and focus the comparison, shortlist, district and combination regions. Label the hotspot sensitivity table. | PASS · ArrowRight moves the results table at 320 px. |
| Maps shared a generic description. | Use the containing section heading with pan and zoom instructions. Identify the mobile navigation button as a dialog opener. | PASS · maps render and the navigation dialog opens and returns focus on Escape. |

Reviewed desktop and mobile screenshots for page hierarchy, navigation, summary cards, map controls, chart colours and labelled filters. Kept the existing Porcelain & Ultramarine palette. Wide tables retain horizontal scrolling inside their panels.

## Browser matrix

| Headless browser on Windows | Routes | Layouts | Result |
|---|---:|---:|---|
| Chrome 159.0.8154.59 | 6 | 54 | PASS |
| Edge 159.0.4402.55 | 6 | 54 | PASS |
| Firefox 153.0 | 6 | 54 | PASS |
| Playwright WebKit 27.2 | 6 | 54 | PASS |

The [browser audit](browser-audit.mjs) checks nine simulated viewport sizes per route, from 320 × 640 to 1440 × 900, including landscape and breakpoint widths. It checks static subpath refresh, active navigation, page titles, visible controls, page and panel overflow, keyboard access, drawer dismissal, next-page focus, page errors and HTTP failures. The 216 layout checks are automated. Screenshot review used Chrome.

The installed Firefox build initially failed with the project's newer Playwright driver. The same audit passed using the matching locally installed Playwright 1.62.0 driver. WebKit used the local Playwright browser via WEBKIT_PATH. No dependencies were added.

## Integration and integrity

- PASS · TypeScript, Vite production build and [Chrome development and production tests](smoke.mjs). These exercise the map, filters, geographic selection, charts, comparisons, CSV, investment screening, methodology, caching and retry.
- PASS · A separate Chrome check simulated unavailable WebGL. Overview statistics remained visible. Restoring WebGL and choosing Try again produced one working map canvas.
- PASS · All 302 protected file hashes matched. All 141 data assets matched in both the source snapshot and production build.

## Remaining limitations

The shared map chunk still triggers Vite’s size warning at approximately 1.11 MB minified. Physical touch devices, Safari, assistive technology and throttled connections remain untested. This review does not certify accessibility conformance. Redistribution permissions remain outstanding for Ookla, WorldPop and boundaries. Keep the build local.
