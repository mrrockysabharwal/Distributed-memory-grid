import { api } from "./api";

/**
 * Lists the placeholder worker records returned by GET /api/workers.
 * The backend currently returns sample data, not connected workers.
 */
export function listWorkers({ token, ...options } = {}) {
  return api.get("/workers", { ...options, token });
}
