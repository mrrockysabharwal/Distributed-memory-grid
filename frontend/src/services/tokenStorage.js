const ACCESS_TOKEN_KEY = "dmg.access-token";
const BASE64_URL_SEGMENT = /^[A-Za-z0-9_-]+$/;

export function isValidAccessToken(value) {
  if (typeof value !== "string") {
    return false;
  }

  const segments = value.trim().split(".");
  if (segments.length !== 3 || !segments.every((segment) => BASE64_URL_SEGMENT.test(segment))) {
    return false;
  }

  try {
    const encodedPayload = segments[1].replace(/-/g, "+").replace(/_/g, "/");
    const paddedPayload = encodedPayload.padEnd(
      Math.ceil(encodedPayload.length / 4) * 4,
      "=",
    );
    const claims = JSON.parse(atob(paddedPayload));
    return (
      typeof claims.sub === "string" &&
      /^\d+$/.test(claims.sub) &&
      Number.isFinite(claims.exp) &&
      claims.exp > Date.now() / 1000
    );
  } catch {
    return false;
  }
}

export function getAccessToken() {
  const token = sessionStorage.getItem(ACCESS_TOKEN_KEY);
  if (token === null) {
    return null;
  }
  if (!isValidAccessToken(token)) {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    return null;
  }
  return token.trim();
}

export function setAccessToken(token) {
  if (!isValidAccessToken(token)) {
    removeAccessToken();
    throw new TypeError("Refusing to store an invalid or expired access token.");
  }
  sessionStorage.setItem(ACCESS_TOKEN_KEY, token.trim());
}

export function removeAccessToken() {
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
}
