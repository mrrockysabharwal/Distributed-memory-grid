# Day 9 — Integration Readiness

## Purpose and status terminology

This is the Day 9 source-based readiness snapshot, not the current integration record. Day 11 later added a gateway health indicator and verified frontend authentication plus one queued job create/retrieval flow; see [`frontend-backend-readiness.md`](./frontend-backend-readiness.md) for current results and remaining gaps. This is not evidence of a live cluster or completed distributed inference. “Implemented” refers only to the behavior currently provided by the relevant code; it does not imply completion of the broader distributed-inference feature.

- **Implemented:** the described operation has working code for its stated scope.
- **Partial:** a working foundation exists, but it does not complete the intended end-to-end operation.
- **Mock/demo:** the response or display is sample data and is not sourced from a live cluster or inference run.
- **Unavailable/disabled:** no usable implementation is present or the route explicitly refuses the operation.

## 1. Project overview

Distributed Memory Grid (DMG) is intended to explore serving large language models by partitioning model layers among worker machines. The design separates a control plane (worker registration, health, partition placement, and scheduling) from a data plane (moving intermediate activations between model stages). A FastAPI gateway and React interface are intended to expose inference, cluster operations, and observability.

The repository currently provides a partially integrated foundation: a FastAPI API with account authentication and persistent user/job records, a routed React application, standalone scheduling/worker/inference modules, and a protobuf contract. The frontend and backend API service modules are not connected to one another through the application pages. The current controller and worker do not establish RPC communication, and inference job creation does not dispatch model work. **Live distributed LLM inference is not demonstrated or operational in the current code.**

## 2. System architecture

```text
Browser
  React + React Router
  Auth context / API client / service modules
        |  HTTP(S), configured base URL (default includes /api)
        |  (service modules exist; routed pages do not call them)
        v
FastAPI gateway (backend.api.main)
  /health
  /api/auth, /api/inference, /api/workers, /api/cluster,
  /api/models, /api/metrics, /api/ws
        |
        +---- SQLAlchemy ---- SQLite by default
        |                     users, inference_jobs
        |
        +---- host telemetry (psutil; optional local CUDA details)

Master / registry / scheduler       Worker / executor
       standalone foundations       standalone foundations
       no connected gRPC runtime    no connected gRPC runtime

proto/cluster.proto: declared RPC contracts, not wired to API/master/workers
```

The FastAPI application is mounted at the `/api` prefix for its router; `/health` is registered separately at the root. The frontend API base defaults to `http://localhost:8000/api`, configurable with `VITE_API_BASE_URL`. The API client accepts relative service paths such as `/workers` and attaches `/api` only through the configured base URL.

The REST gateway can persist accounts and inference job metadata. Worker listings and metrics include demo values; cluster status combines local machine telemetry with hardcoded cluster fields. The WebSocket streams a fixed sample sequence. None of these behaviors proves end-to-end coordination, distributed execution, or live worker monitoring.

## 3. Backend architecture and FastAPI structure

The application entry point is `backend/api/main.py`. It builds the FastAPI app from centralized settings, configures CORS, mounts `backend/api/routes.py` at `/api`, and exposes the public root-level health route. FastAPI's generated OpenAPI and documentation routes are framework utilities, not additional DMG product operations.

| Backend area | Responsibility and current boundary |
|---|---|
| `backend/api/` | FastAPI app, auth endpoints/dependency, REST routes, and demo WebSocket handler. |
| `backend/core/` | Pydantic settings/validation, SQLAlchemy engine and session dependency, password hashing helpers. |
| `backend/models/` and `backend/schemas/` | SQLAlchemy `User` and `InferenceJob` records, UTC datetime handling, and safe user request/response schemas. The inference request schema is inline in `routes.py`. |
| `backend/services/` | User lookup/creation, password authentication, and inference-job create/read persistence functions. |
| `backend/master/` | In-memory worker registry, a health-scan loop, and an in-memory request queue/partition helper. Not connected to API routes or workers. |
| `backend/worker/` | Worker process loop logs local resource heartbeat information; executor has a local layer-forward method. No RPC server/client connection is started. |
| `backend/inference/` | Model loader and token-generation primitives are separate modules. They are not invoked by the HTTP inference route or WebSocket handler; model-layer extraction only handles the recognized architecture and otherwise raises `NotImplementedError`. |
| `backend/monitoring/` | Local host telemetry and an in-memory benchmark collector. `/api/cluster/status` uses host telemetry; `/api/metrics` does not use the collector. |
| `proto/cluster.proto` | Declares coordinator and worker RPC service/message contracts. The running controller and worker do not implement or serve these RPCs. |

REST handlers use FastAPI dependency injection for database sessions and authenticated users. The database dependency closes its session after request processing. Application settings validate the JWT secret, permitted algorithm, token lifetime, log level, and CORS origins.

## 4. Frontend architecture and React structure

The frontend is a React 18 single-page app served/built with Vite. `frontend/src/main.jsx` mounts `BrowserRouter`, `AuthProvider`, and `App`. `App.jsx` defines `/login` and guards the overview, workers, models, inference, and jobs routes with `ProtectedRoute`. `AppShell` supplies shared navigation, theme persistence, and logout UI.

| Frontend area | Current role |
|---|---|
| `src/pages/` | Login/registration form; static/demo dashboard; workers/models/jobs unavailable states; local-only inference prompt form. |
| `src/context/AuthContext.jsx` | Session token-based authenticated state, login, registration, and client-side logout. `currentUser` is always `null`. |
| `src/components/auth/ProtectedRoute.jsx` | Redirects unauthenticated browser navigation to `/login`; this is a UI guard, not a substitute for backend authorization. |
| `src/services/api.js` | Fetch client, URL construction, JSON/form body handling, bearer header option, timeout/abort support, response parsing, and `ApiError`. |
| `src/services/auth.js`, `tokenStorage.js` | Registration/login calls and sessionStorage JWT storage/expiry-shape checks. |
| `src/services/jobs.js`, `workers.js`, `metrics.js`, `models.js` | Client wrappers for selected backend routes; model operations are intentionally absent because the only model route returns 501. |
| `src/hooks/useApi.js` and `src/components/common/ApiStates.jsx` | Reusable request-state/error/loading UI foundation. The hook is not currently used by routed pages. |

The dashboard explicitly labels its displayed worker, performance, resource, and job figures as illustrative data. The workers and models pages show no connected data. The inference page validates that the prompt is nonempty, then explicitly reports that the prompt was not sent. Job history is not connected to the job service. The shared cluster indicator remains “Not connected.”

## 5. Frontend-to-backend communication flow

The integration layers exist, but the normal page flow is currently disconnected:

1. `API_BASE_URL` reads Vite's `VITE_API_BASE_URL`; if unset, it uses `http://localhost:8000/api`.
2. Service functions call the fetch-based client with relative paths. The client supports JSON and URL-encoded bodies, optional explicit bearer tokens, a default 15-second timeout, abort signals, and normalized `ApiError` failures.
3. API tokens are **not attached automatically**. Authenticated service callers must explicitly pass `{ token }`.
4. `useApi` provides request state, retry/cancel/reset, aborts superseded work, ignores stale results, and maps common failures to safe messages. HTTP 401 triggers client logout if the current context was authenticated.
5. In the current routed application, no page imports or calls the backend service modules or `useApi`. Therefore the service layer's presence is not evidence that dashboard, workers, model, job-history, or inference views are integrated.

The frontend client is an HTTP fetch wrapper; it does not implement a WebSocket client. A backend-provided WebSocket URL is therefore not consumed by the current UI.

## 6. Authentication workflow

### Registration

`POST /api/auth/register` is public and accepts a JSON email and password. The schema validates email syntax, requires a password of 8–128 characters, and rejects extra fields. The service trims and lowercases email, hashes the password using `pwdlib`'s recommended password hashing, and persists the new user. Duplicate normalized emails produce `409 Conflict`. The response schema returns user ID, email, active state, and creation time, not the password hash.

### Login and JWT validation

`POST /api/auth/login` is public and uses FastAPI's `OAuth2PasswordRequestForm`. The request is **form-encoded**, with `username` carrying the user's email and `password` carrying the password; it is not a JSON credentials request. Successful authentication returns a bearer JWT. The backend signs an HS256 token with the numeric user ID in `sub` and an expiration claim. The configured default lifetime is 30 minutes. Invalid credentials produce `401`.

Protected HTTP routes use `Authorization: Bearer <token>`. `get_current_user` validates signature and expiry, verifies a numeric subject, loads the user, and rejects missing or inactive accounts. Job retrieval additionally filters by owner, returning `404` for another user's job.

### Browser storage, protected routes, and logout

On login, `AuthContext` stores the access token under a sessionStorage key and marks the browser session authenticated. Session storage is scoped to the current tab/session and cleared on browser session end. The storage helper parses the JWT payload to check expected claim shape and local expiration; it **does not cryptographically verify the signature**. Backend validation remains authoritative.

`ProtectedRoute` protects the authenticated UI routes and redirects to `/login`, remembering the requested path. The current-user context value is always `null`; there is no production current-user endpoint or profile hydration. Logout removes the local token, marks the context unauthenticated, and navigates to `/login`. There is no backend logout/revocation endpoint or refresh-token flow, so logout is client-side token removal only.

### WebSocket limitation

`WS /api/ws/inference/{job_id}` accepts the connection without checking a bearer token, job existence, or ownership. It emits fixed demo status/token/done events and is not connected to generation or persisted job state. Do not treat it as an authenticated inference stream.

## 7. API endpoint inventory

The inventory below lists application-defined endpoints and excludes FastAPI-generated `/openapi.json`, `/docs`, `/docs/oauth2-redirect`, and `/redoc`. The `/api` prefix applies to router endpoints; `/health` is at the root.

| Method and path | Authentication | Implementation status and behavior |
|---|---|---|
| `GET /health` | None | **Implemented, minimal liveness only.** Returns a fixed gateway status. Does not check database, model, worker, or cluster readiness. |
| `POST /api/auth/register` | None | **Implemented.** JSON registration, normalized unique email, password hashing, safe response; `201` success, `409` duplicate. |
| `POST /api/auth/login` | None | **Implemented.** URL-encoded `username`/`password`; username is email. Returns signed bearer token; invalid credentials return `401`. |
| `POST /api/inference/generate` | Bearer JWT | **Partial.** Validates the request and persists a user-owned job with initial status `queued`; returns job details and a WebSocket path. Does not schedule or execute inference, update the job, or populate output/error. |
| `GET /api/inference/jobs/{job_id}` | Bearer JWT; owner-scoped | **Implemented for record retrieval.** Returns the caller's stored job; missing or non-owned jobs return `404`. No job list, cancellation, or execution lifecycle endpoint exists. |
| `GET /api/workers` | Bearer JWT | **Mock/demo.** Returns two hardcoded worker records marked online; does not query the in-memory registry or running workers. |
| `GET /api/cluster/status` | Bearer JWT | **Partial/hybrid.** Reads telemetry for the API host, including optional local CUDA information, but `cluster_state`, `active_workers`, and request count are fixed values. Not a distributed cluster health check. |
| `POST /api/models/load` | None; no auth dependency | **Unavailable/disabled.** Always returns `501 Not Implemented`, including for authenticated callers. No model catalog/detail endpoints exist. |
| `GET /api/metrics` | Bearer JWT | **Mock/demo.** Returns fixed TTFT/throughput/request/RAM values; does not query the in-memory collector or live nodes. |
| `WS /api/ws/inference/{job_id}` | None | **Mock/demo.** Accepts without auth or job lookup and sends a fixed sequence of status, token, and done events. Not connected to job execution. |

Generation accepts `prompt`, optional `model_id` (default `distilgpt2`), `max_new_tokens` (default `50`, range 1–512), `temperature` (default `0.7`, range 0–2), and optional `request_id`. When supplied, `request_id` becomes the primary job ID; duplicate values are not explicitly translated to a controlled conflict response by the route.

No product endpoint currently lists jobs, returns the authenticated current user, lists models, or exposes metrics history. These capabilities are absent, not empty-result endpoints.

## 8. Database architecture and persistent inference jobs

The backend uses SQLAlchemy with Alembic migrations. The default configuration targets a SQLite database at `data/inference_jobs.db`; `DATABASE_URL` can override it with another supported SQLAlchemy URL. The engine enables SQLite foreign-key enforcement and creates parent directories for file-backed SQLite paths. Request sessions are created by `SessionLocal` and closed by the `get_db` dependency.

The persisted application records are:

- **`users`:** integer primary key, unique/indexed email, password hash, active flag, and UTC created/updated timestamps.
- **`inference_jobs`:** string job ID primary key, model ID, prompt, generation parameters, status, nullable output/error, timestamps, and nullable `user_id` foreign key/index.

The migrations establish the base tables and add job ownership. Legacy jobs can remain with `user_id = NULL`; user-scoped job reads do not expose those records. `POST /api/inference/generate` commits a job row with status `queued` and returns after persistence. There is no queue handoff or worker consumer in this request path, so `queued` is not evidence that a job is running. No code in the route/service advances status or records generated output.

There are no persistent worker, model-catalog, cluster-state, or metrics-history tables.

## 9. Error handling and API state management

### Backend

- Pydantic/FastAPI request validation reports invalid requests through standard `422` responses.
- Authentication failures return `401` with a bearer challenge.
- Duplicate registration maps to `409`; inaccessible/missing job reads return `404`.
- Model loading consistently returns `501`.
- The basic health response does not test dependencies or readiness.
- The WebSocket handler catches client disconnects; it does not provide production job/error semantics.
- Database sessions are closed by the dependency. Database/runtime exceptions outside the explicit route mappings should not be assumed to have a friendly product response.

### Frontend

`ApiError` captures HTTP status, parsed details, and client/network failure codes. The API client handles empty/204 responses, parses JSON when indicated, and reports malformed JSON, serialization, timeout, caller-abort, and network errors distinctly. Authentication headers are opt-in per service call.

`useApi` exposes idle/loading/success/error state, request data, retry, cancel, and reset. It aborts replaced/unmounted requests and prevents stale responses from overwriting newer state. It maps common status codes to user-facing messages and logs the user out on a 401 when authenticated; a 403 does not log the user out. Shared loading/error/empty UI components are available, but current pages do not use this hook or those service-driven states. The login page has its own user-safe messages for common auth failures.

## 10. Environment configuration and local setup

Configuration is loaded by Pydantic Settings from environment variables and a root `.env` file. `.env.example` is a template, not a usable production configuration: the JWT key must be replaced with a locally generated random value of at least 32 characters. Do not commit real secrets or paste them into documentation. The application rejects missing/short/example JWT secrets, only permits HS256, validates token lifetime, and rejects wildcard/invalid CORS origins.

Relevant backend settings include `APP_NAME`, `APP_DESCRIPTION`, `APP_VERSION`, `HOST`, `PORT`, `DEBUG`, `LOG_LEVEL`, `CORS_ORIGINS`, `DATABASE_URL`, `JWT_SECRET_KEY`, `JWT_ALGORITHM`, and `ACCESS_TOKEN_EXPIRE_MINUTES`. The default frontend origin allowed by backend settings is the Vite development origin. Set deployment-specific origins explicitly. The current settings default `DEBUG` to true; set an appropriate production value before deployment.

`VITE_API_BASE_URL` is a frontend Vite setting. Its default is `http://localhost:8000/api`; `frontend/.env.example` contains the local development URL. The backend `.env` and frontend Vite environment are separate.

### Local development (PowerShell)

From the repository root, with Python 3.11 available:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit the local `.env` to provide a secure `JWT_SECRET_KEY` and any required local settings. Then apply migrations and start the API:

```powershell
python -m alembic upgrade head
python -m backend.api.main
```

The API defaults to port `8000`; its minimal health URL is `http://localhost:8000/health`. From `frontend\`, install packages and run the Vite server:

```powershell
cd frontend
npm install
npm run dev
```

Vite 8 requires Node.js `^20.19.0` or `>=22.12.0`. `npm run build` creates the production frontend bundle. `frontend/package.json` has no test script.

The Compose file starts the master controller and two worker processes, but its `master` command overrides the Dockerfile's API command. Although port 8000 is published, this Compose configuration does **not** start the FastAPI gateway and is not an end-to-end inference deployment.

## 11. Current integration limitations and known blockers

1. **Frontend/backend disconnection:** service modules and a request-state hook exist, but routed views do not call them. The dashboard is illustrative; workers, models, and jobs pages are unavailable states; the inference prompt stays in the browser.
2. **No production user identity endpoint:** `AuthContext.currentUser` remains `null`; the backend has no current-user route. A test-only route in the auth test suite validates the auth dependency but is not mounted in production.
3. **No token revocation or refresh:** logout only deletes the browser-held token; tokens otherwise remain valid until expiry or user invalidation.
4. **WebSocket unauthenticated and disconnected:** no JWT validation, job ownership check, existence check, or generation integration; current content is fixed demo text.
5. **Inference job is persistence-only:** generation creates a queued row, not a running inference task. The result remains without a worker lifecycle to set output or terminal status.
6. **Model loading disabled:** `POST /api/models/load` always returns 501. The separate model-loader module is not called by the route; its architecture support is limited.
7. **Worker inventory is static:** `/api/workers` returns sample records; master registry state is not exposed or populated by a connected worker service.
8. **Cluster state is not live cluster state:** host telemetry is local to the gateway process, while cluster health/count fields are hardcoded.
9. **Metrics are demo values:** `/api/metrics` does not use `MetricsCollector`; there is no persistent or historical metrics API.
10. **Distributed runtime is not wired:** protobuf contracts, scheduler, communicator, controller, worker, executor, and generation modules exist, but no operational control/data-plane connection is shown. The communicator's current send method is a logging stub that returns success.
11. **Container orchestration does not run the API:** Compose overrides the image command with the controller process. Published ports and service names do not establish functional network services.
12. **No frontend automated test suite:** package scripts offer development and build commands but no test runner script. Build success alone would not validate API behavior or end-to-end integration.

## 12. Testing performed and testing still required

### Repository test coverage observed

The repository contains pytest unit tests under `tests/unit/`. Source inspection shows coverage for:

- User validation, email normalization, password hashing/verification, safe response fields, and timestamps (`test_user.py`).
- Registration/login, JWT acceptance/rejection, and authentication dependency behavior (`test_auth_api.py`).
- Authentication requirements and response shapes for worker/cluster/metrics routes, disabled model loading, and public health (`test_api_protection.py`).
- Authenticated job creation/persistence, owner scoping, unauthorized access, route mounting, and database session closure (`test_inference_jobs.py`).
- Fresh and legacy SQLite migration paths, ownership migration, data preservation, and downgrade behavior (`test_migrations.py`).
- Settings validation (`test_config.py`) and scheduler partition arithmetic (`test_scheduler.py`); a tensor serialization test is also present (`test_tensor_serde.py`).

These are **tests present in the repository**, not a claim that they passed in this task. The Day 8 API audit describes its review as source inspection and says tests were not run during that audit. **No test or build command was run for this documentation-only change.**

### Still required before integration readiness can be claimed

- Run the backend suite in a configured environment, e.g. `python -m pytest tests/unit`, and record the actual result.
- Run `npm run build`; add and run focused frontend tests for auth state, API client behavior, and routed service integration.
- Add integration tests using a running API and a real isolated database for the browser-to-API auth and job flows.
- Verify registration, URL-encoded login, protected API calls, expiration/401 handling, logout, and CORS from the actual frontend origin.
- Verify authenticated, owner-scoped WebSocket access and disconnect/error behavior once the socket is implemented; current behavior is deliberately unauthenticated/demo.
- Verify migrations against a clean database and a backed-up legacy database as part of deployment rehearsal.
- Exercise model loading, queued-to-running/completed/failed job state, generated output persistence, worker registration/heartbeat, scheduling, and inter-worker activation transfer after those features are connected.
- Validate live metric values against known workloads and confirm any latency/throughput units and aggregation windows.
- Test Docker Compose startup and service readiness; the present Compose command does not start the API.

## 13. Future integration roadmap

The following is a dependency-ordered proposal based on code gaps, not a committed schedule:

1. **Close API contract gaps:** add a production current-user operation; formalize response/error schemas; define behavior for duplicate request IDs; clarify health versus readiness semantics.
2. **Connect UI authentication and data views:** use auth, worker, job, and metrics services from pages; pass tokens explicitly; handle loading/empty/error states; show real data only when backend responses are live.
3. **Implement job execution lifecycle:** validate/authorize model selection, enqueue persisted jobs, connect scheduler to execution, persist running/completed/failed state and results, and add listing/cancellation semantics as required by the UI.
4. **Secure and connect streaming:** authenticate the WebSocket, verify job ownership, bind the stream to real job execution, define terminal/error events, and integrate a frontend socket client.
5. **Implement and connect the cluster RPC runtime:** generate/use the protobuf services, implement coordinator and worker RPC servers/clients, register workers and heartbeats, and replace the communicator stub with actual activation transport.
6. **Replace demo telemetry:** connect the API to registry/worker measurements and benchmark collection; define stable metric schemas, history/retention, and units; label any remaining illustrative display data unambiguously.
7. **Make model operations real and controlled:** implement model catalog/availability and authorized load/unload behavior; validate architecture support, resource constraints, and failure handling.
8. **Complete deployment integration:** update Compose to start API, coordinator, and workers with valid configuration, persistent storage, health/readiness checks, and documented ports; test startup and shutdown end-to-end.
9. **Add end-to-end validation:** exercise authentication through actual inference and streamed results across multiple workers, then collect reproducible performance and failure-recovery measurements before describing the system as distributed or real-time.

## Source and verification basis

This readiness document was checked against `README.md`, the prior API audit, frontend integration/architecture docs, development log, FastAPI routes/auth/application, core settings/database/security, SQLAlchemy models and services, frontend API/auth/job/worker/metrics/model services, auth context, request hook, protected route, routed pages, dashboard/layout, tests, migrations, Compose/Docker configuration, and the protobuf/runtime scaffolding. Earlier documentation was used as context only where it agreed with current source.

No actual `.env` file values or secrets are reproduced here. Runtime behavior against a deployed API, a live database other than test fixtures, model weights, a real multi-worker cluster, or production hosting was not verified.
