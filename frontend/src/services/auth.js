import { ApiError, api } from "./api";
import { isValidAccessToken } from "./tokenStorage";

export function register({ email, password }) {
  return api.post("/auth/register", { email, password });
}

export async function login({ email, password }) {
  const response = await api.post(
    "/auth/login",
    new URLSearchParams({ username: email, password }),
  );

  if (
    response?.token_type?.toLowerCase() !== "bearer" ||
    !isValidAccessToken(response.access_token)
  ) {
    throw new ApiError("The authentication endpoint returned an invalid response.", {
      code: "INVALID_AUTH_RESPONSE",
    });
  }

  return response;
}

// The backend has no current-user endpoint; do not make an unsupported request.
