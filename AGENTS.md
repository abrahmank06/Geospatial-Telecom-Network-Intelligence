# PakConnect working agreements

- Read PROJECT_STATUS.md before starting. Continue the current phase. Update it after each milestone with decisions, tests, limitations and next steps. Ask for approval before advancing phases.
- Discuss significant design and architecture choices first. Explain trade-offs, challenge weak assumptions and treat questions as discussion unless implementation is requested.
- Preserve analytical notebooks, inputs, fitted models, thresholds, classifications, tags, Pareto memberships and the verified snapshot. Never invent results. Use dashboard_planning/ and dashboard_export/data_contracts.md for definitions.
- Keep development local. Public distribution requires confirmed permissions for Ookla, WorldPop and administrative boundaries. Never publish raw inputs, audit files or secrets.
- Use a static React and TypeScript app in frontend/ with relative Vite assets and hash routing. Load data on demand from the versioned manifest. Keep identifiers as strings, missing values null and measurements separate from model eligibility. Count distinct measured children for coverage.
- Prioritize plain language, accessible controls, progressive disclosure and Porcelain & Ultramarine tokens. Keep technical explanations optional. Avoid speculative dependencies.
- Test each increment, including responsive navigation and static subpath refresh where applicable. Report failures and untested behaviour honestly.
