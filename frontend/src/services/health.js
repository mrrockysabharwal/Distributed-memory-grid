import { API_BASE_URL } from "./api";

const HEALTH_CHECK_TIMEOUT_MS = 5_000;

function getHealthUrl() {
  const url = new URL(API_BASE_URL);
  const apiRootPath = url.pathname
    .replace(/\/api\/?$/i, "")
    .replace(/\/+$/, "");
  url.pathname = `${apiRootPath}/health`;
  return url.toString();
}

const HEALTH_URL = getHealthUrl();

export async function checkBackendHealth() {
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    HEALTH_CHECK_TIMEOUT_MS,
  );

  try {
    const response = await globalThis.fetch(HEALTH_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      return false;
    }

    const payload = await response.json();
    return (
      payload !== null &&
      typeof payload === "object" &&
      payload.status === "ok"
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}
