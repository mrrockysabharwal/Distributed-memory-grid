import { api } from "./api";

/**
 * Creates a queued inference-job record through POST /api/inference/generate.
 * The backend accepts model_id, prompt, max_new_tokens, temperature, request_id.
 */
export function createInferenceJob(payload, { token, ...options } = {}) {
  return api.post("/inference/generate", payload, { ...options, token });
}

/**
 * Retrieves a job owned by the authenticated user through
 * GET /api/inference/jobs/{job_id}.
 */
export function getInferenceJob(jobId, { token, ...options } = {}) {
  if (typeof jobId !== "string" || !jobId.trim()) {
    throw new TypeError("Inference job ID must be a non-empty string.");
  }

  return api.get(`/inference/jobs/${encodeURIComponent(jobId)}`, {
    ...options,
    token,
  });
}
