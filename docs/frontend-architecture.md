# Frontend architecture

## Technology

The frontend is a React single-page application built with Vite. Its declared package versions are:

- React and React DOM `^18.2.0`
- Vite `^8.4.0` and `@vitejs/plugin-react` `^6.3.0`
- React Router DOM `^7.18.7`
- Tailwind CSS `^3.4.1`, PostCSS, and Autoprefixer
- Lucide React `^0.344.0`

Vite 8 requires Node.js `^20.19.0` or `>=22.12.0`. Tailwind is configured with the v3 PostCSS plugin.

## Directory structure

```text
frontend/
├── index.html
├── package.json
├── package-lock.json
├── postcss.config.js
├── tailwind.config.js
├── vite.config.js
└── src/
    ├── App.jsx
    ├── main.jsx
    ├── index.css
    ├── components/
    │   ├── auth/ProtectedRoute.jsx
    │   ├── common/
    │   ├── dashboard/
    │   └── layout/AppShell.jsx
    ├── context/AuthContext.jsx
    ├── hooks/useApi.js
    ├── pages/
    │   ├── Dashboard.jsx
    │   ├── Workers.jsx
    │   ├── Models.jsx
    │   ├── Inference.jsx
    │   └── JobHistory.jsx
    └── services/
        ├── api.js
        ├── auth.js
        ├── health.js
        ├── jobs.js
        ├── metrics.js
        ├── models.js
        ├── tokenStorage.js
        └── workers.js
```

The source tree has no separate `assets` directory; shared state and API request behavior are organized under `context`, `hooks`, and `services`.

## Application routing

`src/main.jsx` mounts the app under `BrowserRouter`. `src/App.jsx` defines the routes inside the shared `AppShell`; unknown paths redirect to `/`.

| Path | Page | Current content |
| --- | --- | --- |
| `/` | Dashboard | Illustrative cluster/inference summaries; the separate header indicator checks gateway liveness |
| `/workers` | Workers | Empty state; no live worker list |
| `/models` | Models | Empty state; no connected model catalog |
| `/inference` | Inference | Authenticated prompt submission creates a queued job record; it does not execute a model |
| `/jobs` | Job History | Authenticated retrieval by a manually entered job ID; no list endpoint |

## Shared components

- **`AppShell`** — Provides the responsive top navigation, brand, mobile menu, theme toggle, cluster status indicator, routed content outlet, and footer. When authenticated, the indicator checks public `GET /health` and displays checking/connected/disconnected state. This is gateway liveness, not worker or inference readiness.
- **`PageHeader`** — Renders a page eyebrow, title, description, and optional action for the standard content pages. The Dashboard uses its own hero layout.
- **`NetworkBackground`** — Renders the shared decorative SVG node-and-link grid behind all routes. CSS animates the graph drift and node opacity; `prefers-reduced-motion: reduce` disables those animations.
- **`MetricCard`** — A reusable presentational row for a label, value, and detail, used by the dashboard. It does not fetch or calculate metrics.

## Theme

The theme is defined by CSS custom properties in `src/index.css`. The light palette is the stylesheet fallback; `AppShell` initializes the app in dark mode unless `localStorage` contains the value `light` under the key `dmg-theme-v2`. The theme toggle switches between `dark` and `light`, updates `document.documentElement.dataset.theme`, and persists the selection in localStorage. The browser theme-color metadata is also updated when the theme changes.

## API service

`src/services/api.js` exports `API_BASE_URL`, `api`, and `createApiClient`. It reads `import.meta.env.VITE_API_BASE_URL`, falls back to `http://localhost:8000/api`, and removes trailing slashes from the selected value. Authentication, job, and health service modules call the corresponding backend routes; worker and metrics wrappers exist but are not used by routed pages.

The health service derives root `/health` from the API base by removing the trailing `/api`; it sends no JWT and uses a short timeout. Protected job operations receive the caller's token explicitly. The repository's root `.env.example` contains backend settings and does not define `VITE_API_BASE_URL`; an optional frontend override can be provided through Vite's environment configuration.

## Current implementation status

Functional frontend behavior includes client-side routing, responsive navigation, theme switching and persistence, the shared decorative network background, authentication, gateway health status, and authenticated inference-job creation and retrieval. A non-empty inference submission creates a queued record only.

Worker, model, cluster, metric, and generated-output data is absent or explicitly presented as unavailable/demo. The dashboard metrics remain illustrative, and the health indicator does not establish worker connectivity or inference readiness. No real-time streaming or API-driven dashboard metrics are implemented. The Day 11 live test and its limits are recorded in `docs/frontend-backend-readiness.md`.

## Development

From the `frontend/` directory, using a supported Node.js version:

```sh
npm install
npm run dev
npm run build
```

`npm run dev` starts the Vite development server; `npm run build` creates the production bundle. The frontend package currently has no test script.
