# Frontend API integration

This guide describes the current frontend integration foundation. The Day 8 Phase 1 audit records the backend and frontend as originally inspected; this document reflects the later frontend client, authentication, service, and API-state work.

## API client

`frontend/src/services/api.js` uses `fetch` and exports `api`, `createApiClient`, `ApiError`, and `API_BASE_URL`. The base URL defaults to `http://localhost:8000/api`; set `VITE_API_BASE_URL` in the frontend environment to override it. `frontend/.env.example` contains the local development value. Endpoint paths are relative to that base, so service modules use paths such as `/workers` rather than repeating `/api`.

The client supports GET, POST, PUT, PATCH, and DELETE; JSON bodies and responses; URL-encoded bodies for login; empty and 204 responses; configurable timeouts; caller-provided abort signals; and consistent `ApiError` failures. A caller may provide `{ token }` or an explicit `Authorization` header. Tokens are not attached automatically.

## Authentication

`frontend/src/services/auth.js` exports:

- `register({ email, password })` → `POST /api/auth/register` with JSON.
- `login({ email, password })` → `POST /api/auth/login` with URL-encoded `username` (the email) and `password`.

`frontend/src/services/tokenStorage.js` stores the access token in `sessionStorage` and rejects missing, malformed, or expired token values. Its local JWT checks do not verify signatures; the backend remains responsible for token validation and authorization. The frontend does not implement refresh tokens, token revocation, or a current-user request because the backend does not provide those operations.

Protected routes use the existing `AuthProvider` and `ProtectedRoute`. API calls do not automatically read token storage; callers pass the token to protected service functions. `useApi` clears authenticated state on HTTP 401, allowing the protected-route guard to redirect to sign-in. HTTP 403 is treated as a permission error and does not log the user out.

## Service functions

| Module | Export | Backend operation | Notes |
|---|---|---|---|
| `services/workers.js` | `listWorkers({ token, ...options })` | `GET /api/workers` | Requires authentication, but currently returns hardcoded sample workers. |
| `services/jobs.js` | `createInferenceJob(payload, { token, ...options })` | `POST /api/inference/generate` | Requires authentication; creates a queued record but does not run inference. Payload fields are `prompt`, optional `model_id`, `max_new_tokens`, `temperature`, and `request_id`. |
| `services/jobs.js` | `getInferenceJob(jobId, { token, ...options })` | `GET /api/inference/jobs/{job_id}` | Requires authentication and returns only the caller’s job. |
| `services/metrics.js` | `getMetrics({ token, ...options })` | `GET /api/metrics` | Requires authentication, but currently returns fixed demo values. |
| `services/models.js` | No operations exported | — | The only model route, `POST /api/models/load`, always returns HTTP 501; no catalog or detail routes exist. |
| `services/health.js` | `checkBackendHealth()` | `GET /health` | Public gateway liveness check used by authenticated `AppShell`; derives the root health URL from `API_BASE_URL`, sends no JWT, and times out after five seconds. It does not establish database, worker, or inference readiness. |

There are no worker detail/health operations, job-list/cancel/delete operations, or metrics history operations. Do not interpret worker or metrics responses as live data.

## API state and UI

`frontend/src/hooks/useApi.js` accepts an asynchronous callback that receives an `AbortSignal` first, followed by arguments supplied to `execute`. Calls are explicit by default; `{ immediate: true }` opts into an initial request. The hook exposes `status`, `data`, `error`, `execute`, `retry`, `cancel`, and `reset`, aborts superseded/unmounted work, and prevents stale results from replacing newer state. It must be used under `AuthProvider`.

Example:

```jsx
const workersState = useApi((signal) =>
  listWorkers({ token: getAccessToken(), signal }),
);

// Trigger only when appropriate for the view:
void workersState.execute();
```

Hook errors contain user-safe messages rather than raw backend details or stack traces. `ApiErrorState`, `ApiLoadingState`, and `ApiEmptyState` from `components/common/ApiStates.jsx` provide reusable themed UI states. Do not display `ApiError.details` directly.

## Live integration limitations

- The dashboard remains on static sample data and is not connected to these services.
- Day 11 live verification confirmed frontend login, authenticated job creation/retrieval, and one persisted queued record; cross-user isolation was not tested. See `docs/frontend-backend-readiness.md` for details.
- Inference creation persists a queued job only; execution and status updates are not implemented.
- Worker and metrics endpoints are placeholders; model loading is disabled.
- The health indicator reports gateway liveness only; it does not verify worker or model readiness.
- There is no current-user endpoint, token refresh, or authenticated WebSocket flow.
- Stored JWT contents are not cryptographically verified in the browser.
