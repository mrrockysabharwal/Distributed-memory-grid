import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { login as loginRequest, register as registerRequest } from "../services/auth";
import {
  getAccessToken,
  removeAccessToken,
  setAccessToken,
} from "../services/tokenStorage";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => getAccessToken() !== null,
  );
  const [isLoading, setIsLoading] = useState(false);

  const login = useCallback(async (credentials) => {
    setIsLoading(true);
    try {
      const response = await loginRequest(credentials);
      setAccessToken(response.access_token);
      setIsAuthenticated(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const register = useCallback(async (userDetails) => {
    setIsLoading(true);
    try {
      return await registerRequest(userDetails);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const logout = useCallback(() => {
    removeAccessToken();
    setIsAuthenticated(false);
  }, []);

  const value = useMemo(
    () => ({
      status: isAuthenticated ? "authenticated" : "unauthenticated",
      isAuthenticated,
      currentUser: null,
      isLoading,
      login,
      register,
      logout,
    }),
    [isAuthenticated, isLoading, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === null) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
