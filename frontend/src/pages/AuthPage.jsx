import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../services/api";
import { useAuth } from "../context/AuthContext";

function getErrorMessage(error, mode) {
  if (error instanceof ApiError) {
    if (error.code === "NETWORK_ERROR" || error.code === "TIMEOUT") {
      return "Unable to connect to the authentication service. Try again.";
    }
    if (mode === "login" && error.status === 401) {
      return "Email or password is incorrect.";
    }
    if (mode === "register" && error.status === 409) {
      return "An account with that email is already registered.";
    }
    if (error.status === 422) {
      return "Check the email and password requirements and try again.";
    }
  }
  return mode === "login"
    ? "Unable to sign in. Try again."
    : "Unable to create the account. Try again.";
}

function getReturnPath(location) {
  const from = location.state?.from;
  if (
    typeof from?.pathname !== "string" ||
    !from.pathname.startsWith("/") ||
    from.pathname.startsWith("//")
  ) {
    return "/";
  }
  return `${from.pathname}${from.search || ""}${from.hash || ""}`;
}

export default function AuthPage() {
  const { isAuthenticated, isLoading, login, register } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const isRegistering = mode === "register";

  if (isAuthenticated) {
    return <Navigate to={getReturnPath(location)} replace />;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMessage("");
    setNotice("");

    try {
      if (isRegistering) {
        await register({ email, password });
        setMode("login");
        setPassword("");
        setNotice("Account created. Sign in with your credentials.");
        return;
      }

      await login({ email, password });
      setPassword("");
      navigate(getReturnPath(location), { replace: true });
    } catch (error) {
      setErrorMessage(getErrorMessage(error, mode));
    }
  }

  function toggleMode() {
    setMode((currentMode) => (currentMode === "login" ? "register" : "login"));
    setErrorMessage("");
    setNotice("");
  }

  return (
    <div className="mx-auto w-full max-w-md py-10 sm:py-14">
      <section className="rounded-xl border border-dmg-line/15 bg-dmg-surface/80 p-6 shadow-sm backdrop-blur-md sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-dmg-accent">
          Account access
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-dmg-text">
          {isRegistering ? "Create your account" : "Sign in"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-dmg-muted">
          {isRegistering
            ? "Create an account to access the Distributed Memory Grid."
            : "Sign in to continue to the Distributed Memory Grid."}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="auth-email" className="mb-1.5 block text-sm font-medium text-dmg-text">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              className="w-full rounded-lg border border-dmg-line/20 bg-dmg-surface px-3 py-2.5 text-sm text-dmg-text outline-none focus-visible:ring-2 focus-visible:ring-dmg-accent"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-sm font-medium text-dmg-text"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={isRegistering ? "new-password" : "current-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={isRegistering ? 8 : undefined}
              maxLength={128}
              required
              className="w-full rounded-lg border border-dmg-line/20 bg-dmg-surface px-3 py-2.5 text-sm text-dmg-text outline-none focus-visible:ring-2 focus-visible:ring-dmg-accent"
            />
            {isRegistering && (
              <p className="mt-1.5 text-xs text-dmg-subtle">Use 8–128 characters.</p>
            )}
          </div>

          {errorMessage && (
            <p role="alert" className="text-sm font-medium text-dmg-text">
              {errorMessage}
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm text-dmg-muted">
              {notice}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="inline-flex w-full items-center justify-center rounded-lg bg-dmg-accent px-4 py-2.5 text-sm font-semibold text-dmg-accent-text transition-colors hover:bg-dmg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading
              ? "Please wait…"
              : isRegistering
                ? "Create account"
                : "Sign in"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-dmg-muted">
          {isRegistering ? "Already have an account?" : "Need an account?"}{" "}
          <button
            type="button"
            onClick={toggleMode}
            className="font-semibold text-dmg-accent underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dmg-accent"
          >
            {isRegistering ? "Sign in" : "Create account"}
          </button>
        </p>
      </section>
    </div>
  );
}
