# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## OptiShift rendered theme regression

With the strict-auth app running, check the **actual user-facing URL**, not just
a fresh server. This catches stale generated Tailwind colors that jsdom cannot
measure. It checks Login, owner setup, errors, input/button text, theme switching,
reload persistence, and desktop/mobile layout; every checked text pair must meet
4.5:1 contrast.

The check uses an existing Playwright runtime and installed Chrome; it does not
add or install product dependencies. If Playwright is already resolvable, run
`npm run test:theme`. Otherwise point to an existing module:

```bash
PLAYWRIGHT_MODULE="/absolute/path/to/playwright/index.mjs" \
  THEME_TEST_URL=http://localhost:5173 npm run test:theme
```

`BROWSER_CHANNEL` defaults to `chrome`. Optional `THEME_SCREENSHOTS` must name an
existing output directory. The check uses an isolated browser context and mocks
the invalid-login response; it does not need credentials or modify accounts.
Always run this after theme/toolchain changes. Vite restarts automatically when
Tailwind or PostCSS configuration changes to avoid retaining the old palette.
