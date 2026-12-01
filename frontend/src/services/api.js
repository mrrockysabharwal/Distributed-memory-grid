const DEFAULT_API_BASE_URL = "http://localhost:8000/api";
const DEFAULT_TIMEOUT_MS = 15_000;

const configuredApiBaseUrl = import.meta.env?.VITE_API_BASE_URL;
export const API_BASE_URL = (
  typeof configuredApiBaseUrl === "string" && configuredApiBaseUrl.trim()
    ? configuredApiBaseUrl.trim()
    : DEFAULT_API_BASE_URL
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(
    message,
    {
      code = "HTTP_ERROR",
      status = null,
      statusText = "",
      details,
      cause,
    } = {},
  ) {
    super(message, { cause });
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.statusText = statusText;
    this.details = details;
  }
}

function normalizeBaseUrl(baseUrl) {
  if (typeof baseUrl !== "string" || !baseUrl.trim()) {
    throw new TypeError("API base URL must be a non-empty absolute URL.");
  }

  const parsedUrl = new URL(baseUrl.trim());
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new TypeError("API base URL must use HTTP or HTTPS.");
  }
  if (parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw new TypeError("API base URL must not contain credentials, a query, or a fragment.");
  }

  parsedUrl.pathname = parsedUrl.pathname.replace(/\/+$/, "") || "/";
  return `${parsedUrl.origin}${parsedUrl.pathname === "/" ? "" : parsedUrl.pathname}`;
}

function buildApiUrl(baseUrl, endpointPath) {
  if (typeof endpointPath !== "string") {
    throw new TypeError("API endpoint path must be a string.");
  }

  const trimmedPath = endpointPath.trim();
  if (/^[a-z][a-z\d+.-]*:/i.test(trimmedPath) || trimmedPath.startsWith("//")) {
    throw new TypeError("API endpoint path must be relative to the configured API base URL.");
  }

  const suffixIndex = trimmedPath.search(/[?#]/);
  const pathPart = suffixIndex === -1 ? trimmedPath : trimmedPath.slice(0, suffixIndex);
  const suffix = suffixIndex === -1 ? "" : trimmedPath.slice(suffixIndex);
  let relativePath = pathPart.replace(/^\/+/, "").replace(/\/{2,}/g, "/");

  const base = new URL(baseUrl);
  const basePath = base.pathname.replace(/\/+$/, "");
  if (/(?:^|\/)api$/i.test(basePath)) {
    relativePath = relativePath.replace(/^api(?:\/|$)/i, "").replace(/^\/+/, "");
  }

  const combinedPath = relativePath
    ? `${basePath}/${relativePath}`.replace(/\/{2,}/g, "/")
    : basePath || "/";

  return new URL(`${combinedPath}${suffix}`, base.origin).toString();
}

function getErrorMessage(details, status, statusText) {
  if (typeof details === "string" && details.trim()) {
    return details;
  }
  if (details && typeof details === "object") {
    if (typeof details.detail === "string" && details.detail.trim()) {
      return details.detail;
    }
    if (typeof details.message === "string" && details.message.trim()) {
      return details.message;
    }
  }

  return `Request failed with status ${status}${statusText ? ` ${statusText}` : ""}.`;
}

async function readResponseBody(response) {
  if (response.status === 204 || response.status === 205) {
    return undefined;
  }

  const text = await response.text();
  if (!text.trim()) {
    return undefined;
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.toLowerCase().includes("json")) {
    try {
      return JSON.parse(text);
    } catch (cause) {
      throw new ApiError("The API returned invalid JSON.", {
        code: "INVALID_JSON",
        status: response.status,
        statusText: response.statusText,
        details: text,
        cause,
      });
    }
  }

  if (!contentType) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  return text;
}

function validateTimeout(timeoutMs) {
  if (timeoutMs !== null && (!Number.isFinite(timeoutMs) || timeoutMs < 0)) {
    throw new RangeError("Request timeout must be a non-negative number or null.");
  }
}

export function createApiClient({
  baseUrl = API_BASE_URL,
  fetchImpl = globalThis.fetch?.bind(globalThis),
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl);
  if (typeof fetchImpl !== "function") {
    throw new TypeError("The Fetch API is not available in this environment.");
  }
  validateTimeout(timeoutMs);

  async function request(
    endpointPath,
    {
      method = "GET",
      body,
      headers,
      token,
      timeoutMs: requestTimeoutMs = timeoutMs,
      signal,
      ...fetchOptions
    } = {},
  ) {
    validateTimeout(requestTimeoutMs);

    const url = buildApiUrl(normalizedBaseUrl, endpointPath);
    const requestHeaders = new Headers(headers);
    if (!requestHeaders.has("Accept")) {
      requestHeaders.set("Accept", "application/json");
    }
    const isFormBody = body instanceof URLSearchParams;
    if (body !== undefined && !requestHeaders.has("Content-Type")) {
      requestHeaders.set(
        "Content-Type",
        isFormBody
          ? "application/x-www-form-urlencoded;charset=UTF-8"
          : "application/json",
      );
    }
    if (
      typeof token === "string" &&
      token.trim() &&
      !requestHeaders.has("Authorization")
    ) {
      const tokenValue = token.trim();
      requestHeaders.set(
        "Authorization",
        /^Bearer\s+/i.test(tokenValue) ? tokenValue : `Bearer ${tokenValue}`,
      );
    }

    let serializedBody;
    if (body !== undefined) {
      if (isFormBody) {
        serializedBody = body.toString();
      } else {
        try {
          serializedBody = JSON.stringify(body);
        } catch (cause) {
          throw new ApiError("Unable to serialize the JSON request body.", {
            code: "REQUEST_SERIALIZATION_ERROR",
            cause,
          });
        }
      }
    }

    const requestController = new AbortController();
    const abortFromCaller = () => requestController.abort(signal.reason);
    if (signal?.aborted) {
      abortFromCaller();
    } else {
      signal?.addEventListener("abort", abortFromCaller, { once: true });
    }

    let didTimeout = false;
    const timeoutHandle =
      requestTimeoutMs === null
        ? undefined
        : setTimeout(() => {
            didTimeout = true;
            requestController.abort();
          }, requestTimeoutMs);

    try {
      const response = await fetchImpl(url, {
        ...fetchOptions,
        method: String(method).toUpperCase(),
        headers: requestHeaders,
        body: serializedBody,
        signal: requestController.signal,
      });
      const details = await readResponseBody(response);

      if (!response.ok) {
        throw new ApiError(
          getErrorMessage(details, response.status, response.statusText),
          {
            code: "HTTP_ERROR",
            status: response.status,
            statusText: response.statusText,
            details,
          },
        );
      }

      return details;
    } catch (cause) {
      if (cause instanceof ApiError) {
        throw cause;
      }
      if (didTimeout) {
        throw new ApiError(`Request timed out after ${requestTimeoutMs} ms.`, {
          code: "TIMEOUT",
          cause,
        });
      }
      if (signal?.aborted) {
        throw new ApiError("Request was aborted by the caller.", {
          code: "ABORTED",
          cause,
        });
      }
      throw new ApiError(
        "Unable to reach the API. Check the backend availability and CORS configuration.",
        {
          code: "NETWORK_ERROR",
          cause,
        },
      );
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
      signal?.removeEventListener("abort", abortFromCaller);
    }
  }

  return {
    request,
    get: (path, options) => request(path, { ...options, method: "GET" }),
    post: (path, body, options) => request(path, { ...options, method: "POST", body }),
    put: (path, body, options) => request(path, { ...options, method: "PUT", body }),
    patch: (path, body, options) => request(path, { ...options, method: "PATCH", body }),
    delete: (path, options) => request(path, { ...options, method: "DELETE" }),
  };
}

export const api = createApiClient();

export default api;
