# PakConnect local frontend

Use Node.js 24 and npm with the verified local dashboard_export/2025Q1-v1 directory. If unavailable, follow the [offline export instructions](../dashboard_export/README.md). Run from the repository root in PowerShell.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open the local URL printed by Vite. In the same directory, use the following commands for production checks and local preview.

```powershell
npm.cmd run check
npm.cmd run build
node smoke.mjs
node browser-audit.mjs chrome
npm.cmd run preview
```

The root route opens the landing page. Use `#/overview` for the dashboard, `#/presentation` for the talk and `#/methodology` for Model Selection & Limitations. Left and right arrows change slides, Home and End jump to the first and last slides, and the slide counter opens the picker. Escape closes the picker or exits the presentation when outside fullscreen. A link such as `#/presentation?slide=3` opens the grouping example.

The model comparison page uses a small generated module alongside the verified snapshot. From the repository root, run `python -m dashboard_export.model_comparisons` with the local Q1 analytical reports to refresh it. The script checks each method’s footprint counts and estimated population, then exports summary values and occupied 0.1° cells. It leaves analytical files and the release manifest unchanged.

Vite validates measured tile IDs and sums tests from the verified children asset at startup and build time. The opening illustration uses counts grouped into 0.1° cells. Its towers and arcs are illustrative. The browser loads the full tile table only for views that need it.

The smoke test requires installed Google Chrome. It starts its own loopback servers, checks the development and production apps, and refreshes the screenshots. The production build uses relative asset URLs and hash routes. Only the manifest and its verified assets are copied into dist/data. The Pages workflow deploys frontend/dist on pushes to main. The project owner confirmed redistribution permissions for the current dashboard export on 22 December 2026.

The [browser audit](browser-audit.mjs) runs against the existing production build. Pass one or more installed targets, for example `node browser-audit.mjs chrome msedge firefox webkit`. Firefox and WebKit need compatible Playwright builds. Optional FIREFOX_PATH and WEBKIT_PATH select local executables. See [Stage 11 results](STAGE_11.md) for tested versions and limitations.

See the [implementation report](STAGE_3.md) and [project status](../PROJECT_STATUS.md).
