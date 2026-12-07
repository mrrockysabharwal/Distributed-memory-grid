# Backend Health and Architecture Audit

## Executive summary

This is a source-based audit of the backend and its frontend API contract. The code provides a FastAPI gateway, user registration and JWT login, protected worker/cluster/metrics reads, and SQLite/SQLAlchemy persistence for users and inference-job records. It does **not** provide operational distributed inference: the inference endpoint only persists a queued job, model loading is disabled, worker and metrics values are demo data, and the WebSocket sends a fixed sequence without authentication or job linkage.

The application router is mounted under `/api`; `GET /health` is at the root. The React API client defaults to `http://localhost:8000/api`, so its service URL construction matches the backend prefix. The frontend now wires authentication, inference-job creation/detail retrieval, and an authenticated-shell gateway health indicator. Worker, metrics, model, and dashboard metric data remain disconnected or demo-only.

The backend is not proven deployment-ready by this audit. Startup requires a valid `JWT_SECRET_KEY` at settings import time; the template value is deliberately invalid. Database tables are managed through Alembic rather than automatic application startup. Docker Compose overrides the image's API command with the master controller command and therefore does not start the gateway. No migrations, application startup, endpoint requests, tests, or builds were run as part of this audit.

### Endpoint status summary

The ten application-defined operations classify as **4 implemented for their stated limited purpose, 2 partial, 3 mock/demo, and 1 disabled/unavailable**. The four FastAPI-generated documentation routes are additional framework routes and are not counted as DMG operations.

## Backend architecture

```text
Browser (React/Vite)
  └─ frontend services → fetch API client
       └─ default base http://localhost:8000/api
          (auth and job create/detail calls are wired; worker/metrics are not)

FastAPI (backend.api.main)
  ├─ /health
  └─ /api router (auth, jobs, worker/status, model, metrics, WebSocket)
       ├─ SQLAlchemy sessions → SQLite by default
       │    ├─ users
       │    └─ inference_jobs
       └─ local host telemetry for cluster/status

Master / scheduler / worker / inference / distributed modules
  └─ standalone foundations; no connected RPC execution path in current API

proto/cluster.proto
  └─ service contracts only; not an implemented coordinator/worker RPC runtime
```

| Area | Source location | Current responsibility / boundary |
|---|---|---|
| Application and REST/WebSocket routes | `backend/api/main.py`, `backend/api/routes.py`, `backend/api/auth.py` | App creation, CORS, router mount, endpoint handlers, token creation and validation dependency. Auth routes are nested under the central API router. |
| Configuration and database | `backend/core/config.py`, `backend/core/database.py` | Pydantic Settings validation, SQLAlchemy engine/session, SQLite foreign-key pragma, and request-scoped session cleanup. |
| Models and schemas | `backend/models/`, `backend/schemas/user.py` | `User` and `InferenceJob` persistence models, UTC datetime behavior, and registration/response schemas. The inference request schema is inline in `routes.py`. |
| Services | `backend/services/` | User lookup/creation, password authentication, and job persistence/read. |
| Monitoring | `backend/monitoring/` | Local host telemetry and an in-memory benchmark collector. The collector is not used by `/api/metrics`. |
| Model/inference/distribution | `backend/inference/`, `backend/distributed/`, `backend/master/`, `backend/worker/`, `proto/` | Separate foundations; API routes do not dispatch into these modules, and controller/worker processes do not serve or call the declared gRPC contracts. |

The project has one central `APIRouter`; it includes the auth router with the `/auth` subpath, while the application adds the `/api` prefix. There is no separate API router for workers, metrics, or models.

## Application startup and configuration

`backend/api/main.py` creates `FastAPI` using values from `backend.core.config.settings`, adds `CORSMiddleware`, mounts the API router at `/api`, and defines a minimal public `GET /health`. Running `python -m backend.api.main` starts Uvicorn using configured host, port, reload flag, and log level. The source defaults to host `0.0.0.0`, port `8000`, and debug/reload enabled.

Settings are instantiated at module import time. `JWT_SECRET_KEY` has no usable default: it must be supplied, must be at least 32 characters, and cannot be an example/placeholder value. Consequently, an invalid or absent key prevents application import/startup—including access to `/health`. The root `.env.example` is a template and is not directly usable until the key is replaced. Do not copy secret values into this audit or commit the local `.env`.

The application does not create database tables or apply migrations during startup. The database engine/session are configured in `backend/core/database.py`; schema changes are defined in Alembic revisions. The Alembic environment also imports application settings, so migration commands require valid settings, including a valid JWT key.

### Startup and deployment risks

- **Required secret:** a missing, short, or template JWT key prevents settings initialization.
- **Database provisioning:** migrations must have been applied before database-backed registration/job endpoints can work. There is no app-startup migration step.
- **Compose command mismatch:** `docker-compose.yml` overrides the Dockerfile's API command for the `master` service with `python -m backend.master.controller`. Publishing port 8000 does not start FastAPI.
- **Compose configuration:** the Compose service environment does not provide the backend's required JWT key or configure a persistent database volume. The controller does not import gateway settings, so the Compose process may start while the published API port remains inactive.
- **gRPC generation is best-effort in the image:** the Dockerfile invokes `grpc_tools.protoc` with `|| true`, which suppresses a generation failure. The current audit environment does not have `grpc_tools` importable; the Compose runtime does not implement the RPC servers regardless.
- **Heavy optional runtime dependencies:** requirements declare PyTorch, Transformers, and gRPC packages. They are absent from the Python environment checked for this audit. The API route imports do not import the model loader or gRPC services at module load; host telemetry imports PyTorch only optionally and catches `ImportError`. This does not verify inference/model or distributed execution.
- **Test dependency declaration:** `requirements.txt` lists `httpx2`, while the API test suite uses FastAPI `TestClient` (which relies on the Starlette/httpx client stack). Both `httpx` and `httpx2` were importable in the environment checked here, but compatibility from a clean requirements install has not been validated.

## API endpoint inventory

The following inventory lists all application-defined routes found in `backend/api/main.py`, `backend/api/routes.py`, and `backend/api/auth.py`. For the router endpoints, `/api` is the application prefix. Authentication means the backend bearer-token dependency, not merely a frontend protected page.

| Method and path | Authentication | Status | Verified behavior and boundary |
|---|---|---|---|
| `GET /health` | None | **Implemented** | Returns a fixed gateway status. It does not check database connectivity, migrations, workers, models, or inference readiness. |
| `POST /api/auth/register` | None | **Implemented** | Accepts JSON email/password; validates email and password length 8–128, normalizes email, hashes password, persists user, and returns a safe response. Duplicate email returns `409`; request validation can return `422`. |
| `POST /api/auth/login` | None | **Implemented** | Accepts form-encoded `username` and `password`; the username field contains the email. Returns an HS256 bearer token. Invalid credentials return `401`. |
| `POST /api/inference/generate` | Bearer JWT | **Partially implemented** | Accepts prompt, model ID/default, token limit, temperature, and optional request ID. Persists an owned job with status `queued` and returns a WebSocket path. It does not enqueue work, call a model, stream inference output, or advance job status. |
| `GET /api/inference/jobs/{job_id}` | Bearer JWT; owner-scoped | **Implemented** | Retrieves the caller's stored job fields. Missing, unowned, or legacy ownerless job returns `404`. It does not provide job listing, cancellation, or execution state updates. |
| `GET /api/workers` | Bearer JWT | **Mock/demo** | Returns two literal worker records marked online. It does not query the in-memory registry or a live worker. |
| `GET /api/cluster/status` | Bearer JWT | **Partially implemented** | Calls local host telemetry (CPU/memory and optional local CUDA details). Cluster state, active worker count, and active request count are hardcoded; this is not a distributed cluster health response. |
| `POST /api/models/load` | None | **Disabled/unavailable** | Always raises HTTP `501`; no authentication dependency or request schema is applied. No model catalog, model detail, or availability endpoint exists. |
| `GET /api/metrics` | Bearer JWT | **Mock/demo** | Returns fixed TTFT/throughput/request/worker-memory values. It does not use `MetricsCollector` and does not report live worker metrics or history. |
| `WS /api/ws/inference/{job_id}` | None | **Mock/demo** | Accepts immediately, does not validate token/job/ownership, and emits fixed status/token/done events. It is not connected to the generation engine or persisted job state. |

FastAPI's defaults also expose `GET /openapi.json`, `GET /docs`, `GET /docs/oauth2-redirect`, and `GET /redoc`. These are generated documentation utilities, not additional DMG product endpoints.

### Endpoint counts by status

| Status | Count | Routes |
|---|---:|---|
| Implemented | 4 | Health, register, login, owner-scoped job retrieval |
| Partially implemented | 2 | Generate-job persistence, hybrid cluster status |
| Mock/demo | 3 | Worker list, metrics, inference WebSocket |
| Disabled/unavailable | 1 | Model load (501) |

## Database and migration status

The persistence layer uses SQLAlchemy. The default database setting resolves to a repository `data/inference_jobs.db` SQLite path; the root `.env.example` can override it with a relative SQLite URL. SQLite connections set `check_same_thread=False`, enable foreign-key checks, and create the parent directory for a file-backed database. Other SQLAlchemy URLs may be configured, but were not exercised in this audit.

Tables represented by the application models:

- **`users`:** integer primary key; unique/indexed email; password hash; active flag; UTC created/updated timestamps.
- **`inference_jobs`:** string job ID primary key; model ID, prompt, generation parameters, status, nullable output/error, timestamps, and nullable indexed foreign key `user_id`.

The two Alembic revisions are:

1. `20261126_0001_baseline` creates users and inference jobs.
2. `20261126_0002_job_ownership` adds nullable job ownership and its index. It checks for required tables and an already-existing ownership column; it can create the users table for a supported legacy schema that has jobs but no users table. Existing jobs remain unowned rather than being assigned to an arbitrary user.

The migrations and migration tests cover fresh and selected legacy SQLite paths. They were inspected but not run here. `migrations/README.md` documents the legacy stamping preconditions and warns against stamping mismatched schemas. There are no persistent worker, model-catalog, cluster-state, or metrics-history tables.

Job creation commits immediately in `job_service.create_job`. The job stays `queued` unless some separate code changes it; the current request path does not dispatch work or write output/error. The caller-supplied `request_id` is used as the primary key when nonempty; duplicate IDs are not mapped by the route to a controlled conflict response and can result in an unhandled persistence error.

## Authentication and security

- Passwords are hashed and verified through `pwdlib`'s recommended `PasswordHash` implementation. The user tests expect an Argon2-format hash.
- Registration uses a Pydantic `EmailStr` and password length 8–128; email is trimmed/lowercased before persistence.
- Login uses `OAuth2PasswordRequestForm`, so credentials are URL-encoded fields, not JSON.
- JWTs use the configured HS256 algorithm, numeric user ID in `sub`, and `exp`; configured lifetime defaults to 30 minutes and is restricted by settings to 1–10,080 minutes.
- `get_current_user` validates the bearer JWT signature/expiry, validates the numeric subject, loads the user, and rejects absent/inactive accounts. Protected job reads also enforce record ownership.
- No production current-user/profile route, refresh-token operation, or token revocation/logout endpoint exists. Frontend logout is local token removal.
- Worker, cluster, metrics, and job endpoints have bearer dependencies as listed above. The model-load route has no auth dependency despite the disabled handler mentioning administrative authorization.
- The WebSocket does not enforce authentication or ownership.
- Browser JWT parsing only inspects payload shape/expiration; cryptographic verification remains a backend responsibility.

Authentication authorization is currently user-level only; there are no role/scope checks or administrator role. Treat the unauthenticated model-load route as a design blocker before enabling model operations, even though its current implementation always returns 501.

## CORS and environment configuration

`CORSMiddleware` uses `settings.cors_origins`, enables credentials, and allows all HTTP methods and headers. The default origin is the local Vite origin. Settings require at least one valid explicit HTTP(S) origin, reject wildcard origins, and reject URL paths, credentials, query strings, and fragments. The origin allowlist is constrained, but wildcard methods/headers are broader than a least-privilege production policy.

The backend recognizes these environment settings:

`APP_NAME`, `APP_DESCRIPTION`, `APP_VERSION`, `HOST`, `PORT`, `DEBUG`, `LOG_LEVEL`, `CORS_ORIGINS`, `DATABASE_URL`, `JWT_SECRET_KEY`, `JWT_ALGORITHM`, and `ACCESS_TOKEN_EXPIRE_MINUTES`.

`VITE_API_BASE_URL` is a separate frontend build/development setting; it defaults to `http://localhost:8000/api`. The actual `.env` file was not read. Its presence was checked without reading or displaying its values. No secret value is reproduced here.

## Frontend/backend compatibility

The frontend API client builds URLs from `VITE_API_BASE_URL` and service functions use suffixes relative to that base. With the default base, `/auth/register`, `/auth/login`, `/workers`, `/metrics`, and `/inference/...` target the corresponding backend `/api/...` endpoints. The API client supports JSON and URL-encoded request bodies. The auth client correctly sends login as `URLSearchParams({ username: email, password })`; registration sends JSON.

Protected service functions require the caller to pass a token explicitly; the API client does not read token storage or attach the token automatically. Worker, job, and metrics client wrappers correspond to backend endpoints. The model service deliberately exports no operation because the only backend model route returns 501.

The frontend has real registration/login requests through `AuthContext` and `AuthPage`, authenticated job create/detail requests, and a public `/health` request from the authenticated shell. The dashboard metrics remain static; worker and metrics services are not used by routed pages, Models remains unavailable, and Job History retrieves only a manually supplied job ID. No frontend WebSocket client is present. The Day 11 live verification of login and one queued job is recorded in `docs/frontend-backend-readiness.md`; it does not imply end-to-end inference.

## Known limitations and integration blockers

1. **No operational inference path:** job creation persists a queued row; there is no scheduler/worker execution handoff or state/result update.
2. **No connected distributed runtime:** `proto/cluster.proto` declares services, but master/worker entry points do not host or call gRPC services. The worker logs local resource snapshots; it does not connect to its configured master. The communicator is a logging stub that returns success.
3. **No model catalog or enabled model management:** model load returns 501; model loader is not called by the API and has limited architecture extraction support.
4. **Mock cluster observability:** workers and metrics are hardcoded; cluster status mixes host telemetry with hardcoded cluster fields; metrics collector is in-memory and unused by the route.
5. **Unauthenticated demo WebSocket:** no token check, ownership check, or real generation output.
6. **Frontend data operations are partial:** authenticated job create/detail and gateway health are wired, but worker/metrics/model data and dashboard metrics are static or unavailable.
7. **No health/readiness split:** health is a constant response and says nothing about database or model readiness.
8. **Startup depends on local configuration:** placeholder/missing JWT secret blocks app import; migrations also import settings; deployment must provision configuration and apply migrations separately.
9. **Compose does not serve the API:** the master service command replaces the Dockerfile's FastAPI command while port 8000 is published.
10. **Test dependency reproducibility needs confirmation:** the requirements file declares `httpx2`; tests use FastAPI `TestClient`. Although both `httpx` and `httpx2` were importable in this audit environment, a clean install/test run was not performed.
11. **Current local environment is incomplete for model/RPC work:** Python 3.13.14 has no importable `torch`, `transformers`, `grpc`, or `grpc_tools` in the checked environment. Those packages are declared in `requirements.txt`; the absence here prevents validating those paths locally, but does not by itself establish that the API gateway import fails.

## Local verification instructions

The following are instructions only; they were **not executed** in this audit. Use Python 3.11 as targeted by the backend Dockerfile/README, install requirements, and configure a local valid `JWT_SECRET_KEY` of at least 32 characters. Do not use the example placeholder or commit `.env`.

From the repository root in PowerShell:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit the local `.env` securely. Before applying schema changes to an existing database, back it up and verify its current schema. For a fresh/disposable local database only, point `DATABASE_URL` at a new temporary SQLite file (do not rely on the repository's configured database path) and apply the Alembic revisions:

```powershell
$env:DATABASE_URL = "sqlite:///./data/backend-audit-local.db"
python -m alembic upgrade head
python -m backend.api.main
```

Then verify the public liveness response without treating it as readiness:

```powershell
curl.exe -i http://127.0.0.1:8000/health
```

From `frontend\`, configure `VITE_API_BASE_URL` if the gateway is not at its default, then run `npm install` and `npm run dev`. The backend unit suite can be run with `python -m pytest tests/unit`; the frontend declares `npm run build` but no test script. Successful unit tests/build do not establish end-to-end inference or distributed operation.

### Checks actually performed for this audit

- Confirmed branch name and clean worktree before editing.
- Read the FastAPI app/router/auth/settings/database code, SQLAlchemy models/services, both migration revisions and migration instructions, worker/master/telemetry/metrics/model/distributed scaffolding, frontend API/auth/service code, environment key names, requirements, Docker configuration, readiness/API audit docs, and relevant API/auth/job/migration tests.
- Searched frontend source for service and `useApi` call sites; the search found only auth-service usage in context and API error handling, not data-page service usage.
- Checked module availability using `importlib.util.find_spec` without importing the application or reading `.env` values. Python is 3.13.14; `pytest`, FastAPI, SQLAlchemy, Alembic, `httpx`, and core API dependencies were importable; model/RPC modules listed above were not.
- Did **not** start the API, issue HTTP/WebSocket requests, run pytest/build, install packages, inspect `.env` contents, connect to a database, or run/stamp/upgrade/downgrade migrations.

## Recommended next steps

1. **Establish reproducible backend startup and test installation:** validate a clean supported Python environment, correct/confirm the TestClient dependency declaration, and run tests against isolated databases.
2. **Close API security/contract gaps:** add a production current-user route if required, protect model administration before enabling it, define duplicate request-ID behavior, and require authenticated owner-checked WebSocket access.
3. **Deliver one real vertical slice:** connect UI inference submission to persisted job creation, a real execution queue/model path, job state/output updates, and frontend result/status handling. Keep demo data explicitly labeled until replaced.
4. **Implement and connect worker control/data planes:** provide gRPC service implementations and worker registration/heartbeat/partition execution; replace the communicator stub and prove a multi-worker request end to end.
5. **Replace placeholder observability:** wire metrics collectors and worker telemetry to live API responses, define units/aggregation, and add persistence/history only as needed.
6. **Make deployment truthful:** update Compose so the gateway, coordinator, and workers actually start with explicit configuration, durable database storage, and meaningful readiness checks; validate the resulting stack without claiming operational inference until demonstrated.

## Audit basis and items not verified

The existing `docs/integration-readiness.md`, `docs/api-integration-audit.md`, and `README.md` were used as context and checked against the current source; source code was treated as authoritative. This audit inspected declarations and tests but did not execute the backend. No live database contents, credentials, actual `.env` values, HTTP/CORS behavior, generated API schema, model downloads, GPU availability, production deployment, or multi-worker run were verified. The current `.env` file's existence was checked, but its contents were intentionally not read.
