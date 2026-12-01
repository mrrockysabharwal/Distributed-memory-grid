import { api } from "./api";

/**
 * Retrieves GET /api/metrics. The backend currently returns fixed demo values,
 * not live monitoring data.
 */
export function getMetrics({ token, ...options } = {}) {
  return api.get("/metrics", { ...options, token });
}
