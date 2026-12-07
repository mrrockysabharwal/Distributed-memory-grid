# API Contract Verification

## Scope and status labels

This document combines a source comparison of frontend service functions against the current FastAPI implementation with a separately labelled record of live Swagger API results from the current development session. Backend handlers and schemas remain authoritative for request and response contracts; runtime results are limited to the exact operations listed below.

- **Implemented:** the endpoint performs the described function for its current scope.
- **Partially implemented:** some real behavior exists, but the end-to-end operation is incomplete.
- **Mock/demo:** the endpoint returns hardcoded/demo data or a fixed demonstration stream.
- **Disabled/unavailable:** the endpoint refuses the operation or no usable route exists.

## Contract overview

`backend/api/main.py` mounts the API router at `/api`; `GET /health` is at the root. `frontend/src/services/api.js` defaults `API_BASE_URL` to `http://localhost:8000/api`, and each service uses a path relative to that base. With the default base, the current service URLs resolve to the backend routes. No incorrect method/path was found among the existing service functions.

The frontend API client returns the parsed success response without schema validation. On unsuccessful HTTP responses, it rejects with `ApiError`, retaining HTTP status and parsed `details`. It derives a message from a string `detail` or `message`; FastAPI validation `detail` arrays fall back to a generic status message, while the original array remains in `ApiError.details`.

## Frontend service to backend contract table

| Frontend service | Actual backend method and URL | Request contract | Backend success response | Auth and expected status | Status / frontend handling |
|---|---|---|---|---|---|
| `register({ email, password })` | `POST /api/auth/register` | JSON object `{ email, password }`. Email must satisfy `EmailStr`; password length 8–128; extra fields are forbidden. | `201`: `{ id, email, is_active, created_at }`. The password/hash is excluded. | Public. `201` success, `409` duplicate normalized email, `422` invalid body. | **Implemented.** The function sends the correct JSON body and returns the parsed user response unchanged. It does not validate the returned shape; the current AuthPage ignores the response and asks the user to log in. |
| `login({ email, password })` | `POST /api/auth/login` | URL-encoded fields `username` and `password`; the email is passed as `username`. Not JSON. | `200`: `{ access_token, token_type }`, with `token_type: "bearer"`. | Public. `200` success, `401` invalid/inactive credentials, `422` missing/invalid form fields. | **Implemented.** Uses `URLSearchParams`, so the API client sends form encoding. It checks bearer token type and local JWT shape/expiry before returning. `AuthContext` then stores the token. Local payload inspection does not verify the JWT signature; the backend does. |
| `createInferenceJob(payload, { token })` | `POST /api/inference/generate` | JSON object. `prompt` is required. `model_id` defaults to `distilgpt2`; `max_new_tokens` defaults to 50 and must be 1–512; `temperature` defaults to 0.7 and must be 0–2; an optional nonempty `request_id` supplies the job ID. | `200`: `{ job_id, status, model_id, prompt, max_new_tokens, temperature, websocket_url }`; initial `status` is `queued`. No `output`, `error`, or timestamps are returned by this create response. | Bearer JWT required. Normal outcomes: `200`, `401`, `422`. A duplicate supplied job ID is not mapped to a controlled conflict response and can produce an unhandled persistence error (server `500`). | **Partially implemented.** The wrapper uses the correct path/method, JSON body, and explicitly passed token. It forwards arbitrary payloads without client-side validation and returns response data unchanged. The backend persists the queued row only; no model execution or lifecycle update occurs. |
| `getInferenceJob(jobId, { token })` | `GET /api/inference/jobs/{job_id}` | No body. The job ID is URL-encoded by the frontend. | `200`: `{ job_id, model_id, prompt, max_new_tokens, temperature, status, output, error, created_at, updated_at }`. | Bearer JWT required and owner-scoped. `200`, `401`, `404` for missing or non-owned jobs. | **Implemented for record retrieval.** Path and token forwarding match. The function checks for a nonempty ID and passes the parsed response through without runtime schema validation. |
| `listWorkers({ token })` | `GET /api/workers` | No body. | `200`: `{ workers: [...] }`; each current record has `worker_id`, `address`, `device_type`, `available_memory_mb`, `model_partition`, `status`. | Bearer JWT required. `200`, `401`. | **Mock/demo.** Wrapper path/method/token option match and the raw response is returned. It does not validate fields. Backend returns two hardcoded records, not connected workers. |
| `getMetrics({ token })` | `GET /api/metrics` | No body. | `200`: `{ ttft_seconds_avg, tokens_per_second_avg, total_processed_requests, per_node_ram_usage_mb }`. | Bearer JWT required. `200`, `401`. | **Mock/demo.** Wrapper path/method/token option match and the raw response is returned. It does not validate fields. Backend values are fixed and are not read from `MetricsCollector` or live workers. |
| `models.js` | No frontend operation. Backend has `POST /api/models/load`. | No backend request model/body is declared; handler ignores request content. | No success response. Always returns `501` detail. | No backend auth dependency. `501` is unconditional for anonymous and authenticated callers. | **Disabled/unavailable.** The empty frontend module accurately avoids exposing an operation that cannot succeed. No model catalog/detail endpoints exist. |

### Backend endpoints without a frontend service

| Backend operation | Current contract/status | Frontend coverage |
|---|---|---|
| `GET /health` | Public `200` fixed liveness response `{ status, service }`; it is not a readiness/dependency check. | `frontend/src/services/health.js` derives root `/health` by removing the trailing `/api` from `API_BASE_URL`; authenticated `AppShell` checks it once, without a JWT, and times out after five seconds. |
| `GET /api/cluster/status` | Bearer JWT; `200` response has `cluster_state`, `active_workers`, `total_active_requests`, and `master_telemetry`. Host telemetry is real local-process data where available; cluster/count fields are hardcoded. | No service function. No current frontend screen requests this route. |
| `WS /api/ws/inference/{job_id}` | Accepts without token or job lookup; sends `status` event (`job_id`, `status: "processing"`), six fixed `token` events (`job_id`, `token`), then `done` (`job_id`). | No WebSocket service/client. `websocket_url` from job creation is not consumed. |

The application has no backend route for current-user lookup, listing a user's jobs, listing models, or querying metrics history. A frontend function cannot be correctly added for these operations without a corresponding backend contract.

## Authentication, token handling, and errors

### Login and registration

The login contract is form-encoded because the backend uses `OAuth2PasswordRequestForm`. `auth.js` correctly places email in `username` and sends `password` as form data. Registration uses JSON and the expected `{ email, password }` fields. The backend returns a safe registration response; it does not automatically log the new user in or return a token on registration.

### Bearer tokens

`api.js` only adds `Authorization: Bearer ...` when a caller explicitly supplies a nonempty `token` option (or an explicit Authorization header). It does not read `sessionStorage` automatically. The job, worker, and metrics service wrappers forward their `token` option. If neither a token nor an explicit Authorization header is supplied, the call is still sent without a bearer header and the backend responds `401`.

`login()` verifies that the response token type is bearer and that its decoded payload has a numeric-string `sub` and future `exp`. This is a structural/expiry check, not signature verification. The backend verifies signature, expiry, user existence, and active state on protected HTTP requests.

### HTTP errors and frontend handling

Backend errors use FastAPI's standard JSON structure:

- Explicit `HTTPException` responses use `{"detail": "..."}` (for example `401`, `404`, `409`, or `501`).
- Request validation uses `{"detail": [...]}` with structured validation entries and status `422`.

The API client parses these bodies and rejects non-2xx responses as `ApiError` with `status`, `details`, and an extracted or fallback message. It handles network errors, timeouts, caller aborts, and malformed JSON separately. AuthPage maps common login/register errors (`401`, `409`, `422`, network/timeout) to user-facing text. Service wrappers for jobs/workers/metrics do not translate or validate backend errors; they expose the rejecting `ApiError` for a caller to handle.

## WebSocket contract

The backend's path is `WS /api/ws/inference/{job_id}` and the job-create response advertises a relative `/api/ws/inference/{job_id}` URL. The current backend accepts the socket without bearer authentication, job existence/ownership validation, or a job state lookup. It sends one JSON `status` event, a fixed sequence of six `token` events, and one `done` event. The status event contains `event`, `job_id`, and `status`; token events contain `event`, `job_id`, and `token`; the done event contains `event` and `job_id`.

There is no frontend WebSocket client, no authentication mechanism for this route, and no tie to generated model output. A frontend must not present these events as real inference results. Before connecting a client, the server contract needs authentication/ownership, actual job linkage, and defined failure/terminal behavior.

## Earlier live Swagger API contract test results

The following results are retained from an earlier live Swagger session and are not the Day 11 frontend integration run. The current Day 11 run is summarized separately below.

The following results are recorded as live Swagger checks from the current development session. They were supplied for this documentation update; they were not independently rerun while editing this audit. No passwords, JWTs, or other credentials are stored here.

| Operation | Live result | What this verifies |
|---|---|---|
| User registration | `POST /api/auth/register` returned HTTP `201`; the user record was created successfully. | The live registration path accepted the tested request and persisted a user. |
| User login | `POST /api/auth/login` returned HTTP `200`; the OAuth2 password bearer flow returned an access token. | The live form-based login path issued a token. The token value is intentionally omitted. |
| Swagger JWT authorization | Swagger authorized protected API requests successfully after login. | The token could be used by Swagger for the protected requests exercised in that session. The specific additional routes are not identified here. |
| Nonexistent job retrieval | `GET /api/inference/jobs/{job_id}` returned HTTP `404` and `{"detail":"Inference job not found"}` for a nonexistent job. | The live API returned the expected not-found response for the tested ID. |
| Inference job creation | `POST /api/inference/generate` returned HTTP `200`; job ID `5856dfb6-511f-41ba-bebf-52804671fc45`, status `queued`. | The live API created/returned a queued job record. This does not demonstrate that inference started. |
| Owner retrieves created job | `GET /api/inference/jobs/5856dfb6-511f-41ba-bebf-52804671fc45` returned HTTP `200`; the stored request fields were returned correctly to its owner. | The live API allowed the owner to retrieve the created record. |
| Cross-user ownership isolation | A second registered and authenticated account requested the first account's job and received HTTP `404` with `{"detail":"Inference job not found"}`. | The live API concealed the tested non-owned job using the same not-found response. |

These earlier checks confirm the listed Swagger operations for that session. They do not prove model execution, job completion, streaming output, or cluster integration. The earlier cross-user result is distinct from Day 11, where cross-user isolation was not tested.

## Previously inspected but not runtime-tested behavior

The following contracts remain based on source and existing audit/test inspection, not on live Swagger results recorded above:

- Frontend registration request/response parsing, URL construction and configurable base-URL behavior.
- Frontend worker/metrics service-wrapper behavior; the earlier Swagger results do not establish that those frontend functions were used. Day 11 separately exercised frontend login and job create/read.
- Worker-list payload fields and its hardcoded sample values.
- Cluster-status payload and its combination of local host telemetry with hardcoded cluster fields.
- Metrics payload and its fixed demo values.
- Model-load route returning `501`; no successful model response contract or model catalog is available.
- HTTP `401`/`409`/`422` error behavior beyond the specific live `404` results above.
- Frontend page-level integration; source inspection found no worker/job/metrics/model service calls from routed pages.

## Still-unverified capabilities

- Actual LLM/model inference, queued-to-running/completed/failed transitions, and generated output persistence.
- Communication between a worker and master, worker registration/heartbeat over RPC, or inter-worker tensor transfer.
- Any live WebSocket connection, authentication, ownership check, or stream behavior; the source handler remains a fixed demo stream.
- Live worker metrics or live metrics collection/aggregation.
- Browser-to-API frontend integration beyond the live Swagger results listed above, including the frontend's actual bearer-token propagation and CORS behavior.

## Exact mismatches and unsupported assumptions

1. **No direct service path/method mismatch found:** registration, login, job create/read, worker list, and metrics calls use the backend's methods and relative paths when `VITE_API_BASE_URL` includes `/api`.
2. **Base URL override contract is implicit:** service paths omit `/api`, and `api.js` does not append the prefix when a configured base URL is just the backend origin. An override such as `http://localhost:8000` would target `/auth/...`, `/workers`, etc., instead of `/api/...`. The documented/default value must include `/api`, or the client would need explicit normalization.
3. **No response-schema validation:** only login has a narrow response check. Job, worker, and metrics services return backend data as-is; currently their wrapper shape matches the route output, but drift will not be detected at the service boundary.
4. **No job payload contract enforcement in the frontend:** `createInferenceJob` forwards any payload. The backend requires a `prompt` and enforces numeric ranges for token count/temperature; invalid payloads become `422`. The UI currently does not call this service.
5. **No caller-side token enforcement:** protected service functions permit a missing token option and rely on a backend `401`; token propagation is a caller responsibility. Current data pages do not call these service functions.
6. **No worker/metrics schema mismatch, but only sample compatibility:** field names in the current frontend wrappers' documented purpose align with the backend shape; the values are hardcoded. No frontend validation confirms the shape.
7. **No model success contract:** backend model load has no successful response contract and always returns 501; the frontend's lack of a model API function is appropriate. Treating the route as a working model control would be an unsupported assumption.
8. **Job creation is not completed inference:** `status: "queued"` and the returned `websocket_url` are only persistence/route metadata. They do not mean work has started, and the socket currently returns fixed demo tokens.
9. **No service for cluster status, health, or WebSocket:** these routes exist in the backend but lack corresponding frontend service functions. Conversely, anticipated current-user, job-list, model-catalog, and metrics-history calls have no backend endpoints at all.
10. **WebSocket auth/response mismatch with a secure inference expectation:** the advertised stream has no bearer check and its fixed message sequence is not generated output. No frontend code currently assumes otherwise, because there is no socket client.

## Prioritized fixes for the next implementation phase

These are recommendations only; no application code was changed in this audit.

1. **Secure the stream before exposing it:** add a browser-compatible authentication mechanism and job-owner/existence checks to the WebSocket design; define event schemas, error/terminal cases, and connect messages to real job execution. Keep the current demo client-free until then.
2. **Make the base URL convention explicit and enforceable:** smallest safe choice is to require/document `VITE_API_BASE_URL` with the `/api` suffix and validate that at startup, or normalize the prefix centrally. Do not scatter `/api` across service paths.
3. **Define/test service contracts:** add response/request schemas (or equivalent runtime validation) for the service boundary and focused tests covering URL construction, login form encoding, token forwarding, expected response keys, `401/404/409/422/501` error parsing, and timeout/network errors.
4. **Wire only existing useful services into the UI:** login/register already call their services; add authenticated worker/metrics/job reads only where screens need them, passing tokens explicitly and labelling current response values as demo. Do not wire the inference form to a “successful inference” UX until the backend executes jobs.
5. **Complete the job contract before treating it as inference:** decide duplicate `request_id` behavior, build an execution/state/result lifecycle, and specify listing/stream semantics required by the UI. Keep the existing create/get service functions pass-through until those response contracts stabilize.
6. **Treat missing endpoints as separate backend work:** current-user, job listing, model catalog, and metrics history are not frontend path bugs. Specify and implement backend contracts before creating corresponding frontend methods.
7. **Keep model controls unavailable until protected and functional:** model load currently returns 501 without auth; before enabling it, define its request/response and administrative authorization contract.

## Verification basis and items not verified

The comparison used `docs/backend-health-audit.md`, `docs/api-integration-audit.md`, `docs/integration-readiness.md`, the listed frontend service modules, `backend/api/main.py`, `backend/api/routes.py`, `backend/api/auth.py`, the user schema, and user/auth/job services. The route and service declarations were inspected directly; the previously documented API and integration findings were checked for agreement with those sources. The live results above are attributed to the current development session and were not independently repeated during this documentation update.

The earlier audit did not run live HTTP/WebSocket requests, builds, tests, or database operations. A later Day 11 live frontend/backend check is recorded in `docs/frontend-backend-readiness.md`; it created and retrieved one queued job and verified its SQLite row read-only. That run did not test cross-user isolation, model execution, streaming, or cluster integration.

## Day 11 frontend integration result

The authenticated frontend created one job (`d5965a8b-186b-4847-b4f9-74fbf0a2d61c`) with status `queued` and model `distilgpt2`, then retrieved it through Job History. A read-only SQLite check found exactly one matching row with the expected prompt and a non-null owner. Cross-user isolation was not tested in this run. No LLM execution or WebSocket streaming was attempted; see `docs/frontend-backend-readiness.md` for the complete verification record.
