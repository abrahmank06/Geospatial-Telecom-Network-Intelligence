# Stage 3 · Application shell and design system

The app lives in frontend/. The Overview preview uses the Pakistan national record for Q1 2025. It shows 14,662 analysed locations, 6,559 divided by 14,662 as 44.7% lower performance, and 213 primary hotspots. The map space is reserved. The other five routes describe their purpose.

## Structure and decisions

- src/main.tsx defines the six React Router hash routes, desktop sidebar, mobile dialog, header and preview. The native dialog supplies keyboard focus containment and Escape dismissal.
- src/styles.css centralizes the approved Porcelain & Ultramarine tokens in Tailwind. A darker muted text token supports contrast on light surfaces. Geist and IBM Plex Mono are served locally.
- src/ui.tsx contains small presentation components and contextual notices. The five warnings are available for relevant pages. Technical details default to closed.
- src/data.ts loads manifest paths relative to the application. In-flight and successful requests share a memory cache. Failed requests are evicted for retry. Required fields and counts are checked at load time. Detailed datasets retain their source fields, nulls and string identifiers.
- vite.config.ts serves allowlisted assets in development and verifies their SHA-256 values before bundling. The full local distribution is 82,859,218 bytes. Overview requests only manifest.json and overview.json, 128,343 raw data bytes combined, excluding code, fonts and styles.
- Runtime packages are React, React DOM, React Router DOM, Lucide React and the two Fontsource families. Vite, its React plugin, TypeScript, Tailwind with its Vite plugin, type definitions and Playwright Core support building and testing. Native controls suffice for this phase. MapLibre, ECharts, shadcn/ui and Zustand are deferred until a concrete component needs them.

## Checks

TypeScript and production build passed. Chrome 159 passed the development smoke test and all six production routes including direct refresh under /pakconnect/. The browser verified the three values, deferred asset requests, concurrent district request deduplication, keyboard drawer operation, failed-data retry and layout widths of 320, 390, 768 and 1440 pixels. The missing-data test deliberately supplied a null national eligible count and verified recovery from the real export. All 302 protected hashes matched the Stage 1 baseline. The 141 manifest-listed assets and the manifest matched their production copies.

[Desktop capture](screenshots/desktop.png) · [Mobile capture](screenshots/mobile.png)

These are simulated Chrome viewports. Physical devices, other browsers, screen readers and public hosting remain untested. Public distribution requires permission. Stage 4 awaits approval.
