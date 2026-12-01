import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";

function toSafeError(error) {
  if (!(error instanceof ApiError)) {
    return {
      message: "Something went wrong. Please try again.",
      status: null,
      code: "UNEXPECTED_ERROR",
    };
  }

  if (error.status === 401) {
    return {
      message: "Your session has expired or is no longer valid. Please sign in again.",
      status: error.status,
      code: error.code,
    };
  }
  if (error.status === 403) {
    return {
      message: "You do not have permission to perform this action.",
      status: error.status,
      code: error.code,
    };
  }
  if (error.status === 404) {
    return {
      message: "The requested resource could not be found.",
      status: error.status,
      code: error.code,
    };
  }
  if (error.status === 422) {
    return {
      message: "Some submitted information is invalid. Check it and try again.",
      status: error.status,
      code: error.code,
    };
  }
  if (error.code === "NETWORK_ERROR") {
    return {
      message: "Unable to connect to the service. Check your connection and try again.",
      status: error.status,
      code: error.code,
    };
  }
  if (error.code === "TIMEOUT") {
    return {
      message: "The request took too long. Please try again.",
      status: error.status,
      code: error.code,
    };
  }
  if (error.status >= 500) {
    return {
      message: "The service encountered an error. Please try again later.",
      status: error.status,
      code: error.code,
    };
  }
  if (error.code === "INVALID_JSON") {
    return {
      message: "The service returned an unexpected response. Please try again.",
      status: error.status,
      code: error.code,
    };
  }

  return {
    message: "The request could not be completed. Please try again.",
    status: error.status,
    code: error.code,
  };
}

function isCancellation(error) {
  return (
    (error instanceof ApiError && error.code === "ABORTED") ||
    error?.name === "AbortError"
  );
}

/**
 * The request callback receives an AbortSignal first, followed by execute arguments.
 * This hook is intended for components rendered inside the app's AuthProvider.
 */
export function useApi(apiRequest, { immediate = false, initialData = null } = {}) {
  if (typeof apiRequest !== "function") {
    throw new TypeError("useApi requires an asynchronous request function.");
  }

  const { isAuthenticated, logout } = useAuth();
  const apiRequestRef = useRef(apiRequest);
  const authRef = useRef({ isAuthenticated, logout });
  const initialDataRef = useRef(initialData);
  const requestIdRef = useRef(0);
  const controllerRef = useRef(null);
  const lastArgsRef = useRef(null);
  const mountedRef = useRef(false);
  const [state, setState] = useState({
    status: "idle",
    data: initialData,
    error: null,
  });

  apiRequestRef.current = apiRequest;
  authRef.current = { isAuthenticated, logout };
  initialDataRef.current = initialData;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  const execute = useCallback(async (...args) => {
    const requestId = ++requestIdRef.current;
    controllerRef.current?.abort();

    const controller = new AbortController();
    controllerRef.current = controller;
    lastArgsRef.current = args;
    setState({
      status: "loading",
      data: initialDataRef.current,
      error: null,
    });

    try {
      const data = await apiRequestRef.current(controller.signal, ...args);
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return undefined;
      }

      setState({ status: "success", data, error: null });
      return data;
    } catch (error) {
      if (!mountedRef.current || requestId !== requestIdRef.current) {
        return undefined;
      }
      if (isCancellation(error)) {
        setState((current) => ({ ...current, status: "idle", error: null }));
        return undefined;
      }

      if (error instanceof ApiError && error.status === 401 && authRef.current.isAuthenticated) {
        authRef.current.logout();
      }

      setState({
        status: "error",
        data: initialDataRef.current,
        error: toSafeError(error),
      });
      return undefined;
    } finally {
      if (requestId === requestIdRef.current) {
        controllerRef.current = null;
      }
    }
  }, []);

  const retry = useCallback(() => {
    if (lastArgsRef.current === null) {
      return Promise.resolve(undefined);
    }
    return execute(...lastArgsRef.current);
  }, [execute]);

  const cancel = useCallback(() => {
    if (controllerRef.current === null) {
      return;
    }

    requestIdRef.current += 1;
    controllerRef.current.abort();
    controllerRef.current = null;
    setState((current) => ({ ...current, status: "idle", error: null }));
  }, []);

  const reset = useCallback(() => {
    requestIdRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    lastArgsRef.current = null;
    setState({
      status: "idle",
      data: initialDataRef.current,
      error: null,
    });
  }, []);

  useEffect(() => {
    if (!immediate) {
      return undefined;
    }

    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        void execute();
      }
    });
    return () => {
      active = false;
    };
  }, [execute, immediate]);

  return {
    ...state,
    isLoading: state.status === "loading",
    isSuccess: state.status === "success",
    isError: state.status === "error",
    execute,
    retry,
    cancel,
    reset,
  };
}
