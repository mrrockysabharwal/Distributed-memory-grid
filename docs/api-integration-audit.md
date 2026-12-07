# Day 8 — Phase 1: Backend API Integration Audit

## Scope and method

This is the Day 8 repository-code audit, not a live-service test. It documents the implementation as inspected at that time. Day 11 later wired and verified frontend authentication, job create/retrieval, and the gateway health indicator; current status is in [`frontend-backend-readiness.md`](./frontend-backend-readiness.md). The backend limitations described below remain where unchanged.

The application entry point is [`backend/api/main.py`](../backend/api/main.py); there is no `backend/main.py`. Its router is mounted at `/api`, with authentication routes nested at `/api/auth`. The inventory below counts **10 application-defined operations: 9 HTTP routes and 1 WebSocket route**. FastAPI's default documentation endpoints (`GET /openapi.json`, `/docs`, `/docs/oauth2-redirect`, and `/redoc`) are framework-generated and are listed separately.

“Implemented” describes the route's actual behavior, not completion of the broader distributed-inference product. “Mock/demo” means the handler returns hardcoded or generated sample values. “Partial” means some real behavior exists but the route does not fulfill its apparent cluster/inference purpose.

## Backend structure inspected

| Area | Files and observed responsibility |
|---|---|
| API and application | [`backend/api/main.py`](../backend/api/main.py) configures FastAPI, CORS, router mount, and `/health`; [`backend/api/routes.py`](../backend/api/routes.py) defines inference, workers, cluster, model, metrics, and WebSocket routes; [`backend/api/auth.py`](../backend/api/auth.py) defines registration, login, token creation, and bearer validation. |
| Core | [`backend/core/config.py`](../backend/core/config.py) validates application settings, JWT secret/algorithm, and CORS origins; [`backend/core/database.py`](../backend/core/database.py) creates SQLAlchemy engine/session and closes request sessions; [`backend/core/security.py`](../backend/core/security.py) hashes/verifies passwords. |
| Models and schemas | [`backend/models/user.py`](../backend/models/user.py), [`backend/models/inference_job.py`](../backend/models/inference_job.py), [`backend/models/types.py`](../backend/models/types.py), and [`backend/schemas/user.py`](../backend/schemas/user.py). The inference request schema is declared inline in `routes.py`; there are no worker or metrics API schemas. |
| Services | [`backend/services/user_service.py`](../backend/services/user_service.py), [`backend/services/auth_service.py`](../backend/services/auth_service.py), and [`backend/services/job_service.py`](../backend/services/job_service.py) implement user and job persistence operations. |
| Cluster and worker internals | [`backend/master/controller.py`](../backend/master/controller.py), [`backend/master/registry.py`](../backend/master/registry.py), [`backend/master/scheduler.py`](../backend/master/scheduler.py), [`backend/worker/worker_node.py`](../backend/worker/worker_node.py), and [`backend/worker/executor.py`](../backend/worker/executor.py). These are not wired into the HTTP worker/status routes. |
| Inference and distributed internals | [`backend/inference/model_loader.py`](../backend/inference/model_loader.py), [`backend/inference/generation.py`](../backend/inference/generation.py), [`backend/distributed/communicator.py`](../backend/distributed/communicator.py), and [`backend/distributed/pipeline_parallel.py`](../backend/distributed/pipeline_parallel.py). These modules are not called by `/api/inference/generate` or the WebSocket handler. |
| Monitoring | [`backend/monitoring/telemetry.py`](../backend/monitoring/telemetry.py) reads local host telemetry; [`backend/monitoring/metrics.py`](../backend/monitoring/metrics.py) has an in-memory benchmark collector. The `/api/metrics` handler does not use that collector. |
| Database migrations | [`migrations/versions/20261126_0001_baseline.py`](../migrations/versions/20261126_0001_baseline.py) creates users and inference jobs; [`migrations/versions/20261126_0002_job_ownership.py`](../migrations/versions/20261126_0002_job_ownership.py) adds nullable job ownership. [`migrations/env.py`](../migrations/env.py) loads application model metadata. |
| Tests | Eight unit-test modules exist under `tests/unit/`; relevant API, auth, job-ownership, and migration coverage is summarized below. Tests were inspected, not run as part of this documentation-only audit. |

### Persistence observed

The default database URL is SQLite at `data/inference_jobs.db` (overridable by settings). The persisted tables are:

- `users`: integer `id`, unique indexed email, password hash, active flag, and created/updated timestamps.
- `inference_jobs`: string `job_id`, model ID, prompt, generation parameters, status, nullable output/error, timestamps, and nullable `user_id` foreign key/index.

The nullable ownership column supports legacy jobs; the migration tests verify that legacy rows remain unowned instead of being assigned to a user. There are no persisted worker, model-catalog, cluster, or metrics tables.

## Endpoint inventory

All paths below are the paths exposed by the application, including the `/api` router prefix. Request/response fields are taken from the route code and declared Pydantic schemas. Unless otherwise stated, FastAPI validation failures use `422`.

| Method and URL | Purpose | Authentication | Request | Response | Status codes / implementation |
|---|---|---|---|---|---|
| `GET /health` | Basic gateway liveness response. | None | No parameters or body. | `{"status":"ok","service":"DMG Gateway"}` | `200`; **Implemented** as a minimal process response. It does not check database, workers, or model readiness. |
| `POST /api/auth/register` | Create a user. | None | JSON: `email` (EmailStr), `password` (8–128 chars); extra JSON fields are forbidden. | `id`, normalized `email`, `is_active`, `created_at`; password/hash are excluded by `UserResponse`. | `201`, `409` duplicate email, `422` invalid input; **Implemented**. |
| `POST /api/auth/login` | Authenticate and issue access token. | None | Form URL-encoded fields `username` and `password`; `username` is used as the email. Not a JSON login body. | `{"access_token":"…","token_type":"bearer"}` | `200`, `401` invalid credentials, `422` missing/invalid form fields; **Implemented**. |
| `POST /api/inference/generate` | Persist a queued inference-job record and return its ID/stream URL. | Bearer JWT required. | JSON: `prompt` (required string); optional `model_id` defaults to `"distilgpt2"`; `max_new_tokens` defaults to `50`, range `1..512`; `temperature` defaults to `0.7`, range `0..2`; optional `request_id` defaults to `null`. | `job_id`, `status`, `model_id`, `prompt`, `max_new_tokens`, `temperature`, `websocket_url`. Initial status is `"queued"`. | `200`, `401`, `422`; **Partial**—creates a database record but does not execute inference, enqueue work, or advance job state. A duplicate caller-supplied primary-key `request_id` is not handled as a conflict by the route and may surface as an unhandled server error. |
| `GET /api/inference/jobs/{job_id}` | Retrieve a job owned by the authenticated user. | Bearer JWT required. | Path parameter `job_id`; no body. | `job_id`, `model_id`, `prompt`, `max_new_tokens`, `temperature`, `status`, `output`, `error`, `created_at`, `updated_at`. | `200`, `401`, `404` when absent or not owned by the caller; **Implemented** for owner-scoped record retrieval. There is no worker lifecycle updating the returned status/output. |
| `GET /api/workers` | Return worker-list-shaped data. | Bearer JWT required. | No parameters or body. | `{"workers":[{"worker_id","address","device_type","available_memory_mb","model_partition","status"}, ...]}` | `200`, `401`; **Mock/demo**—the route returns two literals (`worker-1`, `worker-2`) marked online. It does not query `WorkerRegistry`. |
| `GET /api/cluster/status` | Return cluster status and master telemetry. | Bearer JWT required. | No parameters or body. | `cluster_state`, `active_workers`, `total_active_requests`, `master_telemetry`. Telemetry has `cpu_percent`, `total_memory_mb`, `available_memory_mb`, `memory_percent`, `has_gpu`, `gpu_info`; GPU entries contain device index/name and allocated/reserved memory. | `200`, `401`; **Partial/hybrid**—telemetry is read from the API host using `psutil` and optional CUDA information, while `"healthy"`, `active_workers: 2`, and `total_active_requests: 0` are hardcoded. It is not a measurement of the distributed workers. |
| `POST /api/models/load` | Reserved model-loading route. | None. | No request fields are declared; the handler does not parse a body. | `{"detail":"Model loading is disabled because administrative authorization is not configured."}` | `501` unconditionally; **Not implemented/disabled**. Tests confirm it returns `501` for both anonymous and authenticated callers, including when a JSON body is supplied. |
| `GET /api/metrics` | Return metrics-shaped data. | Bearer JWT required. | No parameters or body. | `ttft_seconds_avg`, `tokens_per_second_avg`, `total_processed_requests`, `per_node_ram_usage_mb`. | `200`, `401`; **Mock/demo**—the handler returns fixed values (`0.12`, `24.5`, `0`, and worker RAM values `850`/`820`). It does not read `MetricsCollector`. |
| `WS /api/ws/inference/{job_id}` | Stream a status, text tokens, and completion event. | None. | Path parameter `job_id`; no authenticated handshake or job lookup. | On acceptance, sends `{"event":"status","job_id":"…","status":"processing"}`, then six fixed `token` events, then `{"event":"done","job_id":"…"}`. | WebSocket handshake `101`; **Mock/demo**—the route streams a fixed phrase, ignores job existence/ownership, and does not update the persisted job. Disconnect is caught. |

The response field names for worker, cluster, and metrics routes are inline dictionaries rather than named response models. There is no declared job-generation response schema either.

### Framework-generated routes

FastAPI's default docs are enabled by `FastAPI(...)` in `backend/api/main.py`. These are framework utilities, not product APIs: `GET /openapi.json` returns the generated OpenAPI document; `GET /docs` and `GET /redoc` serve documentation UIs; `GET /docs/oauth2-redirect` serves the Swagger OAuth redirect helper. They are unauthenticated by default. Counting these four utilities, there are 14 application-visible route paths; the product API count remains 10.

## Endpoint categories and implementation status

| Category | Implemented | Partial | Mock/demo or disabled | Missing capabilities |
|---|---|---|---|---|
| Health and system status | `GET /health` (basic liveness only). | `GET /api/cluster/status` (host telemetry plus hardcoded cluster fields). | — | Readiness/dependency checks and trustworthy cluster health/counts. |
| Authentication | `POST /api/auth/register`, `POST /api/auth/login`. | — | — | A production `/api/auth/me` or equivalent current-user route; roles/admin authorization; token refresh/revocation. |
| Inference jobs | `GET /api/inference/jobs/{job_id}` (owner-scoped record read). | `POST /api/inference/generate` (record creation only). | — | Model execution, state transitions, job listing/counts, cancellation/retry, and persisted outputs/errors. |
| Workers | — | — | `GET /api/workers` returns fixed sample workers. | API endpoints to register/list real registry workers, report heartbeat/resources, and retrieve worker detail. |
| Models | — | — | `POST /api/models/load` is registered but always returns `501`. | Model catalog/detail/availability, authorized load/unload, and state reporting. |
| Monitoring and metrics | Local host telemetry is used by `/api/cluster/status`; it is not cluster telemetry. | `/api/cluster/status` as above. | `GET /api/metrics` returns fixed values. | Real worker-level metrics, request metrics integration, history/time-series/range queries, and definitions for units/aggregation. |
| WebSocket communication | — | — | `WS /api/ws/inference/{job_id}` emits fixed messages without auth or job linkage. | Authenticated, owner-checked streaming tied to actual job execution and lifecycle. |

Across the 10 application-defined operations, the mutually exclusive status count is **4 implemented, 2 partial, 3 mock/demo, and 1 registered but not implemented (the disabled model-load route)**. This classifies existing routes; absent capabilities listed below are not additional discovered endpoints.

No route is currently registered for listing inference jobs, obtaining the current user, listing models, or retrieving metric history. These are absent capabilities, not endpoints that return empty results.

## Authentication audit

1. **Registration:** `UserCreate` validates an email and an 8–128 character password. `user_service` trims/lowercases the email, hashes the password with `pwdlib`'s recommended password hash, and persists the user. Duplicate normalized emails return `409`.
2. **Login:** `/api/auth/login` uses `OAuth2PasswordRequestForm`; clients send form fields `username` and `password`, with the email in `username`. Inactive/unknown users and incorrect passwords produce the same `401` response.
3. **Token creation:** `create_access_token` signs a JWT with `HS256` using the configured secret. Claims are numeric user ID in `sub` and an `exp` expiration. Default lifetime is 30 minutes.
4. **Validation:** `OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)` reads `Authorization: Bearer <token>`. `get_current_user` verifies the signature/expiry using the configured algorithm, validates the numeric subject, loads the user, and rejects missing/inactive users with `401` and `WWW-Authenticate: Bearer`.
5. **Protected HTTP routes:** generation, single-job retrieval, workers, cluster status, and metrics use `get_current_user`. Job retrieval is additionally owner-scoped and returns `404` for another user's job. Worker and monitoring reads require any active user; there are no role/scope checks.
6. **Current-user route:** No production route exposes the resolved user. `tests/unit/test_auth_api.py` mounts a test-only `/test/current-user` endpoint to exercise the dependency; that test route is not part of the application.
7. **WebSockets:** The inference WebSocket accepts immediately and does not validate an Authorization header, JWT, job ID, or job owner. Its current payload is mock data, but this must be resolved before real job output is streamed.

Configuration validation requires a non-placeholder JWT secret of at least 32 characters and only permits `HS256`; token lifetime must be between 1 and 10,080 minutes. CORS origins default to `http://localhost:5173`; configuration rejects empty/wildcard origins and validates HTTP(S) origin syntax. CORS allows credentials and wildcard methods/headers. `debug` defaults to `true`, so deployment configuration should explicitly set production-safe values.

### Authentication examples from implementation

Registration request:

```http
POST /api/auth/register
Content-Type: application/json

{"email":"user@example.com","password":"StrongPass123"}
```

Successful registration returns `201` with the safe user response:

```json
{
  "id": 1,
  "email": "user@example.com",
  "is_active": true,
  "created_at": "<database datetime>"
}
```

Login uses form encoding, not JSON:

```http
POST /api/auth/login
Content-Type: application/x-www-form-urlencoded

username=user%40example.com&password=StrongPass123
```

Successful login returns:

```json
{"access_token":"<signed JWT>","token_type":"bearer"}
```

Protected HTTP calls use:

```http
Authorization: Bearer <access_token>
```

## Request/response examples for other routes

### Create a persisted inference job

```http
POST /api/inference/generate
Authorization: Bearer <access_token>
Content-Type: application/json

{
  "model_id": "distilgpt2",
  "prompt": "Hello",
  "max_new_tokens": 50,
  "temperature": 0.7
}
```

The route creates a job with status `"queued"` and responds with:

```json
{
  "job_id": "<generated UUID>",
  "status": "queued",
  "model_id": "distilgpt2",
  "prompt": "Hello",
  "max_new_tokens": 50,
  "temperature": 0.7,
  "websocket_url": "/api/ws/inference/<job_id>"
}
```

This is not evidence that generation started. Current code does not invoke `GenerationEngine`, `ModelPartitionLoader`, `RequestScheduler`, or a worker.

### Worker and metrics placeholders

`GET /api/workers` currently returns the following literal structure to authenticated callers:

```json
{
  "workers": [
    {
      "worker_id": "worker-1",
      "address": "127.0.0.1:50052",
      "device_type": "cpu",
      "available_memory_mb": 4096,
      "model_partition": "layers 0-2",
      "status": "online"
    },
    {
      "worker_id": "worker-2",
      "address": "127.0.0.1:50053",
      "device_type": "cpu",
      "available_memory_mb": 4096,
      "model_partition": "layers 3-5",
      "status": "online"
    }
  ]
}
```

These are route literals, not connected workers. `GET /api/metrics` similarly returns fixed values:

```json
{
  "ttft_seconds_avg": 0.12,
  "tokens_per_second_avg": 24.5,
  "total_processed_requests": 0,
  "per_node_ram_usage_mb": {"worker-1": 850, "worker-2": 820}
}
```

### WebSocket message example

The WebSocket sends this fixed event sequence, with the supplied path ID substituted:

```json
{"event":"status","job_id":"example-job","status":"processing"}
{"event":"token","job_id":"example-job","token":"Distributed "}
{"event":"token","job_id":"example-job","token":"Memory "}
{"event":"token","job_id":"example-job","token":"Grid "}
{"event":"token","job_id":"example-job","token":"inference "}
{"event":"token","job_id":"example-job","token":"is "}
{"event":"token","job_id":"example-job","token":"working!"}
{"event":"done","job_id":"example-job"}
```

The code sleeps briefly between token events, but the content is fixed; this is not model output or live progress.

## Frontend-to-backend mapping

The frontend exports `API_BASE_URL` from `frontend/src/services/api.js` (default `http://localhost:8000/api`), but repository search found no `fetch`, Axios, WebSocket, or service usage elsewhere in `frontend/src`. There is no frontend authentication flow or token storage. The UI currently remains local and does not contact the backend.

| Dashboard section / UI | Current frontend data | Candidate backend route(s) | Required fields and current gap |
|---|---|---|---|
| Cluster overview | Static “Not connected”; 8 total, 6 active, 2 inactive. | `GET /api/cluster/status`, `GET /api/workers` | The UI needs authoritative state and total/active/inactive counts. Current count/state fields are hardcoded; `/api/workers` returns two mock `online` workers, not the UI's four example workers or a registry listing. |
| Inference overview | Static 24 total, 18 completed, 6 pending. | `GET /api/inference/jobs/{job_id}` only | No list or aggregate-count route exists. A single job response cannot provide dashboard counts. |
| Worker topology | Static master `master-01` and four sample workers (`worker-01` … `worker-04`). | `GET /api/workers` | Current endpoint returns two different, hardcoded IDs. No master endpoint, registry connection, or actual topology/partition response is exposed. |
| CPU/RAM cards | Static cluster averages/capacity and four static worker CPU/RAM values. | `GET /api/cluster/status`, `GET /api/metrics` | `master_telemetry` is real API-host telemetry (not worker/cluster aggregates); `/api/metrics` worker values are constants. No per-worker CPU/RAM endpoint exists. |
| Resource utilization charts | Deterministic local CPU/RAM series for 1, 6, and 24 hours. | `GET /api/metrics` | No historical/time-series route, timestamps, or requested time range exists. Current metrics are fixed summary values. |
| Benchmark & Performance | Static latency, throughput, request count, success rate, and four illustrative model rows. | `GET /api/metrics` (partial overlap only) | Metrics route has fixed TTFT/throughput/request/RAM values; it does not provide latency, success rate, model comparison, or benchmark provenance. `MetricsCollector` exists but is not connected to the API. |
| System Summary | Static explanatory status (“Live telemetry · Not available”). | `/health`, `/api/cluster/status` | `/health` confirms only the gateway response; cluster route mixes host telemetry and fixed values. No complete readiness or cluster health contract exists. |
| Inference page / job history | Form explicitly does not send prompts; job history is empty. | `POST /api/inference/generate`, `GET /api/inference/jobs/{job_id}`, WebSocket route | The backend can persist/read a job, but does not generate output, list jobs, or stream real results. Frontend has no API/auth/WebSocket client. |
| Workers / Models pages | Explicitly show no connected worker/model data. | `GET /api/workers`, `POST /api/models/load` | Worker route is sample data; model route always returns `501`. No model catalog endpoint exists. |

The dashboard's sample figures must not be copied into a backend integration as if measured. Backend worker IDs/statuses and dashboard worker IDs/statuses also differ (`worker-1`/`online` versus `worker-01`/`Active`); agree a canonical identifier and status vocabulary before wiring the UI.

## Tests and implementation evidence

Inspected relevant tests under `tests/unit/`:

- `test_auth_api.py`: registration response safety, duplicate registration, form login, token validation, expired/invalid/malformed tokens, missing token, inactive/nonexistent-user behavior through a test-only route.
- `test_api_protection.py`: auth requirements and response shapes for workers, cluster status, metrics; model loading returns `501` for anonymous and authenticated requests; health is public.
- `test_inference_jobs.py`: authenticated job persistence/retrieval, supplied IDs, owner isolation, missing jobs, unauthenticated requests, and WebSocket route mounting.
- `test_migrations.py`: fresh and legacy schema upgrade/downgrade and preservation of old unowned jobs.

The other unit modules cover configuration, users, scheduling, and tensor serialization. The inspected tests establish the current contracts, but they do not prove external worker connectivity or real inference. In particular, WebSocket coverage verifies route mounting, not authentication or actual generation.

## Integration gaps, risks, and recommendations

1. **Define stable response schemas first.** Add/agree schemas for jobs, workers, cluster status, metrics, and WebSocket events. Decide status values, timestamp format, units, and aggregation semantics. Current dictionaries are unversioned and several values are literals.
2. **Integrate worker registry and telemetry.** The in-memory `WorkerRegistry` supports registration/heartbeat/active-worker calculations, but `/api/workers` does not use it. `WorkerNode` currently logs local CPU/RAM in its heartbeat loop; it does not send a heartbeat to the master. The `MasterController` is not instantiated by the FastAPI entry point.
3. **Connect inference lifecycle end to end.** The route only stores a queued row. Wire the scheduler/model/worker execution path, update persisted status/output/error, and define list/count/cancel operations needed by the dashboard. Define duplicate `request_id` semantics (reject with a documented conflict or make submission idempotent).
4. **Do not label host telemetry as cluster telemetry.** `/api/cluster/status.master_telemetry` reads the API host. Use distinct master and worker measurements and derive aggregate counts/state from live registry data.
5. **Replace metric constants and implement history.** `MetricsCollector` is in-memory and disconnected from `/api/metrics`; decide whether metrics are ephemeral or persisted, how time windows work, and how the frontend's 1h/6h/24h series map to the API.
6. **Protect future administrative and streaming operations.** `/api/models/load` is currently harmlessly disabled but unauthenticated; require appropriate administrative authorization before enabling it. Authenticate WebSocket connections and verify the token's user owns the requested job before streaming real data.
7. **Complete frontend integration deliberately.** Add a shared API client using `VITE_API_BASE_URL`, authentication handling, error/loading states, and a WebSocket client only after the backend contracts and auth behavior are ready. Keep current sample data clearly separate until then.
8. **Set production configuration explicitly.** Confirm deployed CORS origins, disable debug mode, provide a strong environment-managed JWT secret, and decide token refresh/revocation and rate-limiting policies.

## Unresolved integration questions

- Should dashboard CPU/RAM describe the API host, master node, each worker, or cluster aggregates?
- What are the canonical worker IDs and status enum, and should inactive workers remain in the workers response?
- Which job states and transitions are supported, and what is the contract for errors, cancellation, and retries?
- Should metric history be retained, and what sampling interval/time-range response is required?
- What model catalog and benchmark source will replace the current illustrative rows?
- What authenticated WebSocket handshake approach should the frontend use, given that browser WebSocket APIs do not expose arbitrary Authorization headers?
