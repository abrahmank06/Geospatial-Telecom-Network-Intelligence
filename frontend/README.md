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
npm.cmd run preview
```

The smoke test requires installed Google Chrome. It starts its own loopback servers, checks the development and production apps, and refreshes the two screenshots. The production build uses relative asset URLs and hash routes. Only the manifest and its verified assets are copied into dist/data. Keep dist local until redistribution permissions are confirmed.

See the [implementation report](STAGE_3.md) and [project status](../PROJECT_STATUS.md).
