# Frontend–Backend Integration Readiness

## Summary

The frontend uses the API client for registration/login and has authenticated inference-job creation and owner-scoped job-detail lookup. The authenticated application shell checks the public backend liveness endpoint and updates its connection indicator. Worker, metrics, and model views remain disconnected or placeholders. The inference API stores queued job records only; actual execution and real streaming are not implemented.

The default local URLs and CORS settings are compatible when the frontend is served from Vite's default `http://localhost:5173` origin and the API is available at `http://localhost:8000`. The earlier Phase 4 browser checks used mocked API responses. The later Day 11 live verification created and retrieved exactly one queued job; its results are recorded below. Actual inference execution, connected workers, live metrics, and authenticated streaming are not implemented end to end.

## Architecture

### Frontend

- React 18 single-page application, built and served by Vite 8; React Router defines `/login`, `/`, `/workers`, `/models`, `/inference`, and `/jobs`.
- `main.jsx` mounts `BrowserRouter` and `AuthProvider`. All pages except `/login` are inside the client-side `ProtectedRoute`.
- `services/api.js` is a `fetch`-based client with URL-encoded and JSON request support, timeout/abort handling, and `ApiError` failures. The `auth`, `jobs`, `metrics`, `models`, `workers`, and `tokenStorage` modules provide the service boundary.
- `services/health.js` derives the root `/health` URL from `API_BASE_URL` by removing its trailing `/api` path. `AppShell` checks it once when authenticated and uses a short timeout; the endpoint does not require a JWT.
- `AuthContext` uses the auth service; access tokens are stored in browser `sessionStorage`. Protected service calls receive a token explicitly; the API client does not read storage or attach the token automatically.
- `useApi` provides request, loading/error state, cancellation, and logout on an authenticated `401`. The Inference and Job History pages use it for authenticated job create/detail requests.

### Backend

- FastAPI application in `backend/api/main.py`; the API router is mounted at `/api`, with public `GET /health` at the root. FastAPI's default interactive docs are available at `/docs` when the service is running.
- Authentication and user/job persistence use SQLAlchemy and the configured database (SQLite by default). Protected HTTP routes validate bearer JWTs and scope job retrieval to the owner.
- The master controller, worker process, registry, model loader, generation engine, and metrics collector exist as separate foundations. They are not wired into the HTTP routes as a functioning distributed inference system.
- `docker-compose.yml` starts the master controller and two worker processes. Its `master` command overrides the Dockerfile's API command, so the Compose configuration does not start the FastAPI gateway despite publishing port 8000.

## Development URLs and configuration assumptions

| Component | Local URL / setting | Source and assumptions |
|---|---|---|
| Vite frontend | `http://localhost:5173` by default | `vite.config.js` only registers the React plugin; it does not set `server.host`, `server.port`, `server.strictPort`, or a proxy. Vite may choose another port if 5173 is occupied. |
| FastAPI gateway | `http://localhost:8000` | Backend defaults are `HOST=0.0.0.0` and `PORT=8000`. `python -m backend.api.main` starts the gateway when settings validate. |
| API base URL | `http://localhost:8000/api` | Both `frontend/.env.example` and the fallback in `services/api.js` use this value. `VITE_API_BASE_URL` can override it. The override must include `/api`; an origin-only value such as `http://localhost:8000` would target `/auth/...` and `/workers` rather than `/api/auth/...` and `/api/workers`. |
| Health check | `http://localhost:8000/health` | Public liveness response. It does not check database, workers, or inference readiness. |

The frontend environment file and backend `.env` are separate. Vite reads `VITE_API_BASE_URL` from its environment files when starting/building; `.env.example` is an example and is not automatically loaded as the active environment file. Backend startup additionally depends on valid backend settings, including a non-placeholder JWT signing secret. No active `.env` values were inspected or reproduced for this audit.

No Vite development proxy is configured. Browser calls go directly to the configured API URL. With the default URLs, the request is cross-origin because the ports differ, so successful browser access depends on backend CORS middleware.

## CORS compatibility

**Compatible for the default Vite origin, subject to runtime configuration.**

- `backend/core/config.py` defaults `CORS_ORIGINS` to `["http://localhost:5173"]`; `backend/api/main.py` applies that list as `allow_origins`, with credentials, methods, and headers enabled.
- The frontend's default origin is the same exact origin. The API client sends JSON content type for JSON bodies and sends an `Authorization` header when a service caller supplies a token; the backend CORS middleware permits those headers and methods.
- The origin comparison is exact. `http://127.0.0.1:5173`, a different Vite port, or another frontend host is not covered by the default. Configure `CORS_ORIGINS` for the actual browser origin in those cases. The settings validator rejects wildcard origins.
- If environment overrides replace `CORS_ORIGINS`, compatibility depends on those configured values. No live OPTIONS preflight or browser request was run to verify the effective runtime settings.

## Existing API integration status

The route paths below assume the default `/api` base URL. Service wrappers use relative paths and, except for auth calls, return parsed responses without full runtime schema validation.

| Frontend service / page | Backend operation | Current status |
|---|---|---|
| `auth.js` used by `AuthPage` | `POST /api/auth/register` (JSON `{email, password}`); `POST /api/auth/login` (URL-encoded `username`, `password`) | Paths and request encodings match FastAPI. Registration returns a safe user record but does not log the user in. Login checks bearer token type and local JWT shape/expiry, then `AuthContext` stores it. |
| `jobs.js` | `POST /api/inference/generate`; `GET /api/inference/jobs/{job_id}` | Paths, methods, request encodings, and explicit token forwarding match. Inference submits the prompt and displays the returned ID/status. Job History retrieves details by manually entered ID. Creation stores a `queued` job; it does not dispatch work. Retrieval is owner-scoped. |
| `workers.js` | `GET /api/workers` | Wrapper matches the route and forwards a supplied token. The route returns two hardcoded workers. No routed page calls it. |
| `metrics.js` | `GET /api/metrics` | Wrapper matches the route and forwards a supplied token. The route returns fixed demonstration values. No routed page calls it. |
| `models.js` | Backend only: `POST /api/models/load` | No frontend operation. The backend route always responds `501`; there is no model catalog/detail route. |
| No frontend service | `GET /api/cluster/status` | Authenticated route exists, but its worker/request counts and cluster state are hardcoded. No frontend service or page calls it. |
| `health.js` used by authenticated `AppShell` | `GET /health` | Public root liveness request derives the URL from `VITE_API_BASE_URL`, has a five-second timeout, validates an `{status: "ok"}` response, and displays `Checking...`, `Connected`, or `Not connected`. No JWT is attached; no polling is performed. |
| No frontend WebSocket client | `WS /api/ws/inference/{job_id}` | Route exists, but is unauthenticated, does not verify job existence/ownership, and emits a fixed demonstration token sequence. Job creation's `websocket_url` is not consumed. |

`tokenStorage.js` checks JWT structure and expiry in the browser, but does not verify signatures; the backend performs authoritative JWT validation. `AuthContext.currentUser` remains `null`, and there is no current-user endpoint, token refresh, or revocation mechanism. The frontend route guard is not a substitute for backend authorization.

## Static and placeholder content

- **Dashboard:** `pages/Dashboard.jsx` uses local sample cluster counts, job counts, performance figures, resource summaries, and worker readings. Its charts, topology, and benchmark comparison also use local samples. The page labels them as illustrative/demo values; none are fetched from the API.
- **Connection indicator:** `AppShell` checks public `GET /health` when authentication becomes active. It reports gateway liveness only; it does not establish worker connectivity or inference readiness.
- **Workers:** the page is an empty state and does not call `listWorkers`.
- **Models:** the page is an empty catalog state; no model data is fetched.
- **Inference:** submits a prompt to create a queued job record; it does not poll, execute inference, or open a WebSocket. The displayed job ID/status come from the API response.
- **Job History:** retrieves one job by ID. There is no backend list endpoint, so it cannot show a list of the user's jobs.
- **Backend responses:** worker records and metrics are fixed examples; `cluster/status` mixes local-process telemetry with fixed cluster fields; WebSocket output is fixed sample text.

## Mismatches, blockers, and risks

1. **Not fully end-to-end:** Day 11 verified login and one authenticated job create/retrieve flow, but worker, metrics, model, and dashboard data remain unconnected, and the job is not executed.
2. **API base-path convention:** the configured base must include `/api`; an origin-only override silently addresses the wrong paths. No Vite proxy compensates for this.
3. **Vite port/origin variation:** because port and strict-port behavior are not configured, Vite may serve from a different port when 5173 is occupied. That origin will fail the default exact-match CORS allowlist unless backend configuration is updated.
4. **No live inference lifecycle:** job creation only persists a queued record. No route dispatches it to the generation engine, updates its status/output, or handles duplicate caller-supplied `request_id` values as a controlled conflict.
5. **No safe/real streaming contract:** the WebSocket is unauthenticated and ownership-blind and returns mock tokens. It must not be presented as job output or exposed as production inference before its contract and authorization are fixed.
6. **Worker data is disconnected:** the worker process logs local resource use but does not connect to or register with the master. The API worker list bypasses the registry and returns static records.
7. **Metrics contract is disconnected:** the route returns hardcoded keys (`ttft_seconds_avg`, `tokens_per_second_avg`, `total_processed_requests`, `per_node_ram_usage_mb`). `MetricsCollector.summary()` uses different names (`avg_ttft_seconds`, `avg_tokens_per_second`, `total_requests`) and is not used by the route.
8. **Missing backend operations:** current-user lookup, a user's job list, model catalog/details, and metric history have no backend endpoints. Job History and Models cannot be populated from existing contracts alone.
9. **Compose does not launch the API:** the published API port does not imply a running gateway because the Compose master command replaces the Dockerfile's API command.
10. **Runtime configuration is environment-specific:** the Day 11 local run verified the running gateway, authenticated browser requests, and configured SQLite persistence for this environment. It does not certify other deployment settings or origins. A valid backend JWT secret is required for application startup.
11. **Historical audit snapshots:** `docs/api-integration-audit.md` and `docs/integration-readiness.md` preserve Day 8/Day 9 findings and now link to this report for current Day 11 status. The frontend architecture and API integration guides have been updated for the current source.
12. **No frontend integration tests:** backend unit tests cover route/auth behavior, but there are no frontend test scripts or browser-level tests for URL construction, token propagation, CORS preflight, or UI-to-API workflows.

## Existing validation options

- Backend API contract/auth tests: `python -m pytest tests/unit/test_auth_api.py tests/unit/test_api_protection.py tests/unit/test_inference_jobs.py`. These use FastAPI `TestClient` and temporary databases for API fixtures; they verify server-side behavior, not browser CORS or frontend service calls.
- Backend configuration tests: `python -m pytest tests/unit/test_config.py`. They cover the default Vite CORS origin and validation/override of configured origins, but do not exercise CORS middleware preflight.
- Frontend production compile: from `frontend\`, run `npm run build`. `frontend/package.json` has no test or end-to-end script; a successful build does not demonstrate backend connectivity.
- There is no committed browser integration test script. Phase 4 used temporary in-browser mocked responses to verify the job create/detail UI and bearer forwarding; it did not test a live browser-origin API request.

## Prioritized implementation plan for remaining integration phases

1. **Make local startup and origin configuration reproducible.** Document/standardize the frontend API base URL with `/api`, the exact Vite origin, backend settings required for startup, and supported override behavior. Ensure the API gateway is actually started in the chosen local/Compose workflow.
2. **Add focused service-level and browser integration verification.** Test API URL joining, login form encoding, token forwarding, request/response shapes, and error handling. Add a browser-origin CORS/preflight check and a smoke workflow covering registration, login, and an authenticated API request without printing credentials or tokens.
3. **Define and implement real backend cluster/metrics contracts.** Connect worker registration/heartbeats and the registry to API responses; replace constants with measured data; align metric names with the collector and specify empty/unavailable states.
4. **Complete the job execution lifecycle before wiring inference UI.** Connect job creation to model execution and status/output persistence; define duplicate request ID, failure, cancellation, and retrieval/list semantics. Add a user-scoped job-list endpoint for Job History.
5. **Secure and specify streaming before consuming it.** Require a browser-appropriate authenticated connection, validate job ownership/existence, define event/error/terminal schemas, and stream actual generation output linked to job lifecycle.
6. **Add missing model and identity contracts.** Define authenticated current-user and model catalog/detail behavior. Keep model-load controls unavailable until its request/response and administrative authorization are implemented.
7. **Continue page integration incrementally.** The current job create/detail flow is record-only. The header health indicator reports gateway liveness only; connect dashboard cluster status and worker/metrics views only against real contracts, and keep remaining demo content clearly labelled.

## Phase 1 audit limits

This section records the original Phase 1 audit scope: no application code or configuration was changed, no migration or database operation was run, and no server/browser request was made at that time. The later Day 11 runtime verification is recorded below.

## Phase 2 — Authentication integration

### Findings and change

The existing frontend authentication flow already matches the backend contract and required behavior:

- Registration calls `POST /api/auth/register` with JSON `{ email, password }`. A successful registration returns to sign-in; it does not automatically log the user in. `409` duplicate-email and `422` validation responses have user-safe messages.
- Login calls `POST /api/auth/login` with URL-encoded `username` (the email) and `password`. The frontend checks the bearer response and token shape/expiry, then stores the token through `tokenStorage` in `sessionStorage`.
- `ProtectedRoute` redirects unauthenticated users to `/login` with their original location in router state. Successful login returns to that path; logout removes the stored token and `AppShell` navigates to `/login`.
- No `/auth/me` endpoint or duplicate authentication system was added. Passwords and tokens are not shown in user-facing messages.

One frontend adjustment was necessary: `AuthPage` now shows an explicit, non-sensitive temporary-service message for HTTP `5xx` responses instead of the generic fallback. Existing handling remains for login `401`, duplicate registration `409`, validation `422`, network failures, and timeouts. The refreshed layout, theme, responsive styling, and password visibility control are unchanged.

### Verification results

| Check | Result | Live or mocked |
|---|---|---|
| `GET http://localhost:8000/health` | HTTP `200`; read-only health probe. | Live local gateway; no registration/login was attempted. |
| `python -m pytest tests/unit/test_auth_api.py -q` | **11 passed.** Covers registration success (`201`), duplicate registration (`409`), successful bearer login (`200`), invalid credentials (`401`), and token validation. The tests use isolated temporary SQLite databases and test credentials. | Real FastAPI application code through `TestClient`; isolated test database, not the live gateway/database. |
| `npm run build` (from `frontend\`) | **Passed** with Vite 8.4.0; 1,480 modules transformed. | Local production build; does not make API requests. |
| Vite SSR ad hoc service-contract check with mocked `fetch` | **Passed.** Asserted registration URL/method/JSON content type/body and login URL/method/form content type/`username`+`password`; used a synthetic token only in memory. | Mocked frontend network; not a live backend test. No test file or dependency was added. |
| Existing frontend test suite | No frontend test files or test script are present. | Not applicable. |

A first attempt to import the frontend modules directly with Node failed because Node does not resolve the Vite source's extensionless imports; the same mocked assertions passed when rerun using Vite's SSR module loader.

At the end of Phase 2, the live gateway was reachable, but live registration/login was deliberately not run because registration would persist a user. The later Day 11 test used an existing account and is documented below; no account was created.

### Remaining authentication notes

- There are still no frontend automated test files for AuthPage rendering, context state, redirects, token storage, or UI error messages. The successful build and mocked service-contract check do not prove browser behavior against the running server.
- Stored JWT contents are structurally checked client-side but signatures are verified only by the backend, as intended.
- A live browser-origin registration/login flow remains unverified to avoid creating persistent accounts. The default local CORS configuration and live health endpoint were verified separately; health success alone does not verify CORS or authentication.

## Phase 3 — JWT persistence and protected routes

### Findings and implementation changes

Inspection and browser verification found no confirmed lifecycle or route defect, so no application code was changed. The existing implementation:

- Stores valid login tokens through `tokenStorage` in `sessionStorage` and initializes `AuthContext` from that storage on app startup/reload.
- Rejects malformed or expired JWT-shaped values, removing them from storage when `getAccessToken()` runs. The client checks token structure, numeric subject, and expiry; only the backend verifies the signature.
- Redirects unauthenticated visits to `/login` while retaining the requested pathname, search, and hash. Successful mocked login returns to that destination.
- Clears storage and authentication state on logout. `AppShell` replaces the current route with `/login`; subsequent protected-route navigation is redirected.
- Handles `401` in `useApi` by clearing authentication; handles `403` with a safe permission message without logging the user out. `useApi` does not expose backend details in its UI error object.

### Browser verification results

All browser checks below used the local Vite application and synthetic test values. Login was fulfilled by an injected mocked `fetch`; no live API requests or database changes were made.

| Scenario | Result |
|---|---|
| Valid token through login | **Passed.** Mocked bearer response was accepted and stored in `sessionStorage`; login request contract was observed by the mock. |
| Same-tab refresh | **Passed.** The stored token remained available after reload and the protected Workers route remained rendered. |
| Malformed token | **Passed.** After reload, storage was cleared and the user remained on the login route. |
| Expired token | **Passed.** After reload, storage was cleared and the user remained on the login route. |
| Token visibility | **Passed for the synthetic token.** The token was absent from rendered page text and observed browser console messages. Synthetic error details were also absent from the `useApi` error state/message. |
| Unauthenticated protected-route access | **Passed.** Direct navigation to `/workers` redirected to `/login`. |
| Original destination after login | **Passed.** The requested `/workers?filter=recent#overview` pathname, query, and hash were preserved through login. |
| Authenticated protected page | **Passed.** The Workers page rendered after mocked login and after reload. |
| Logout | **Passed.** The logout action cleared the storage entry and redirected to `/login`. Direct navigation to `/workers` afterward redirected back to `/login`. |
| `401 Unauthorized` | **Passed at hook level with a synthetic `ApiError`.** `useApi` logged out and cleared the token; the user-safe expired-session message was returned without the synthetic token/password details. The associated route redirect was verified separately through the protected-route navigation checks, not with a live HTTP `401`. |
| `403 Forbidden` | **Passed at hook level with a synthetic `ApiError`.** Authentication and the stored token remained; the safe permission-denied message was returned without synthetic sensitive details. |

These are ephemeral browser checks, not committed test files. The error cases were injected as `ApiError` instances; they did not exercise a live API response or the `fetch` client's HTTP parsing.

### Build, tests, and remaining issues

- `npm run build` from `frontend\`: **passed** with Vite 8.4.0; 1,480 modules transformed.
- Existing frontend test files/scripts: **none found**. No frontend test runner was added.
- Backend tests and live backend auth were **not run** for Phase 3. No backend code, database records, or migrations were changed.
- UI, theme, and responsive layout were not changed.
- Remaining test limitation at the end of Phase 3: 401/403 behavior was verified with synthetic hook errors, not live API responses. Phase 4 now exercises `useApi` from the Inference and Job History pages, but no live 401/403 response was tested.
- Remaining security limitation: browser-side JWT checks are not signature verification; backend verification remains authoritative. No `/auth/me` endpoint is available or used.

## Phase 4 — Inference job integration

### Contract and implementation

`InferencePage.jsx` is not present; the routed page is `frontend/src/pages/Inference.jsx`.

- The inference form calls the existing `createInferenceJob` service through `useApi`, passing the access token from `tokenStorage` and the hook's abort signal. It submits JSON containing the trimmed `prompt`; backend defaults provide `model_id=distilgpt2`, `max_new_tokens=50`, and `temperature=0.7`. It does not send an optional `request_id`.
- A successful POST displays the returned `job_id`, raw backend `status`, and returned model ID. It explicitly states that a stored queued record does not mean model execution or generated output.
- Job History accepts a manually entered job ID and calls the existing `getInferenceJob` service with the stored token. It displays the returned ID, status, model, settings, and timestamps; actual output is shown only if the API returns a non-empty output value. It has no list/cancel behavior because those endpoints do not exist.
- Both views show loading, error, and empty/validation states. Errors use the safe messages from `useApi`; the inference POST has no automatic retry to avoid accidentally creating duplicate jobs after an uncertain network failure.
- No worker activity, progress, completion, or WebSocket output is fabricated. No backend code, dependencies, or database records were changed.

### Phase 4 verification results

| Check | Result | Live or mocked |
|---|---|---|
| `npm run build` (from `frontend\`) | **Passed** with Vite 8.4.0; 1,483 modules transformed. | Local production build. |
| `python -m pytest tests/unit/test_inference_jobs.py -q` | **9 passed.** The suite validates authenticated create/retrieve contracts, queued persistence, ownership, unauthenticated rejection, and not-found behavior. Its fixtures use temporary SQLite databases. | FastAPI application code through `TestClient`; no persistent development DB jobs. |
| Empty inference prompt | **Passed.** Validation appeared and no API request was made. | Browser with mocked `fetch`. |
| Create queued job | **Passed.** Mock observed `POST /api/inference/generate`, JSON content type/body with the prompt, and bearer authorization. Loading state appeared; the returned mock ID and `queued` status were displayed with the no-execution notice. | Browser with mocked `fetch`; no real job created. |
| Retrieve job details | **Passed.** Mock observed `GET /api/inference/jobs/mock-job-101` with bearer authorization. Loading state appeared; the returned job fields and no-output notice were displayed. | Browser with mocked `fetch`. |
| Missing job | **Passed.** Mock `404` was shown as the safe not-found error state, with authenticated GET path. | Browser with mocked `fetch`. |

At the time of these earlier mocked Phase 4 checks, no live inference request was sent and no persistent job was created. The later Day 11 live job verification is documented below.

### Remaining limitations

- There is no job-list or cancellation endpoint; Job History requires the user to paste a job ID.
- A job is persisted with the current queued status, but the backend does not execute it, update a real lifecycle, or generate output. The advertised WebSocket is intentionally not used because it emits mock tokens.
- No model catalog is available and model loading returns `501`; the page uses the backend defaults rather than offering model selection.
- Browser verification is ad hoc/mocked; no frontend test suite is configured. Backend contract tests run against an isolated test database, not the live development database.

## Day 11 — Phase 4: Final live integration verification

This verification used the running FastAPI backend and React frontend on 2026-12-07. It used an existing account; no account was created. No application source, schema, or migration was changed.

| Check | Result |
|---|---|
| Backend health | `GET /health` returned a healthy response. The authenticated shell displayed `Connected`. |
| Frontend login | Successful. The existing account reached protected pages. The frontend stores the JWT in `sessionStorage`; no credential or token value was recorded. |
| Authenticated API request | Inference creation succeeded through the frontend. The backend route requires a Bearer JWT, and the frontend job service forwards the stored token. |
| Job creation | Exactly one `POST /api/inference/generate` job was created. Job ID: `d5965a8b-186b-4847-b4f9-74fbf0a2d61c`; status: `queued`; model: `distilgpt2`. Backend defaults were used. |
| Job retrieval | Job History retrieved the same ID while authenticated. The response/UI showed `queued` and `distilgpt2`; the stored prompt matched the submitted test marker. Retrieval is owner-scoped. |
| SQLite persistence | A read-only query against the configured SQLite database found exactly one row for this job. Status, model, prompt, and non-null owner assignment matched. No unrelated user rows were read. |
| Cross-user isolation | **Not tested in this live run.** No second account credentials were available for the test; no account was created. |

The health indicator calls the public root `GET /health`, deriving the backend root from the configured API base URL by removing its trailing `/api`. It does not require a JWT and times out after five seconds. It reports gateway liveness only; it does not verify database readiness, worker connectivity, live telemetry, model availability, or inference execution.

### Remaining integration gaps

- No real LLM execution or job lifecycle advancement; jobs remain queued records.
- No genuine token streaming. The existing WebSocket route is a fixed demonstration stream and was not tested.
- No user job-list endpoint; Job History requires a manually supplied job ID.
- No cancellation endpoint.
- No live worker telemetry; worker and metrics views remain disconnected/demo data.
- No live cross-user ownership-isolation test in this phase. The backend retrieval path is owner-scoped, but this phase only retrieved the job as its owner.

No additional jobs, users, or database changes were made outside the single job created by the live API request. No WebSocket was opened and no inference completion/output is claimed.
