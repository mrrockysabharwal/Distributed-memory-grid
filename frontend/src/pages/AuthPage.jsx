import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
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
    if (error.status >= 500) {
      return "The authentication service is temporarily unavailable. Please try again later.";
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
  const [showPassword, setShowPassword] = useState(false);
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
    <div className="mx-auto flex w-full max-w-[1200px] flex-col items-center gap-8 px-5 py-8 sm:px-8 sm:py-12">
      <section className="hero-atmosphere w-full rounded-3xl border border-dmg-line/15 px-4 py-10 text-center shadow-sm sm:px-8 sm:py-12">
        <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-dmg-accent/30 bg-dmg-accent-soft/80 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.18em] text-dmg-accent shadow-sm shadow-dmg-glow/10">
          <span className="h-2 w-2 animate-pulse rounded-full bg-dmg-accent" aria-hidden="true" />
          Distributed LLM infrastructure
        </p>
        <h2 className="mx-auto mt-7 max-w-3xl font-display text-5xl font-bold leading-[1.04] tracking-[-0.035em] text-dmg-text sm:text-6xl lg:text-7xl">
          Inference,
          <br />
          <span className="dmg-gradient-text">distributed.</span>
        </h2>
        <p className="mx-auto mt-6 max-w-2xl text-base leading-7 text-dmg-muted sm:text-lg sm:leading-8">
          Orchestrate language model workloads across a distributed memory grid.
          Monitor your cluster and prepare inference requests from one workspace.
        </p>
      </section>

      <section className="dmg-card w-full max-w-md rounded-2xl p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-dmg-accent">
          Account access
        </p>
        <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-dmg-text">
          {isRegistering ? "Create your account" : "Sign in"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-dmg-muted">
          {isRegistering
            ? "Create an account to access the Distributed Memory Grid."
            : "Sign in to continue to the Distributed Memory Grid."}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="auth-email" className="mb-1.5 block text-sm font-semibold text-dmg-text">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              placeholder="operator@dmg.grid"
              className="w-full rounded-xl border border-dmg-line/25 bg-dmg-surface px-3.5 py-2.5 text-sm text-dmg-text outline-none transition-all placeholder:text-dmg-subtle/75 focus:border-dmg-accent focus:ring-2 focus:ring-dmg-accent/25"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-sm font-semibold text-dmg-text"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                autoComplete={isRegistering ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={isRegistering ? 8 : undefined}
                maxLength={128}
                required
                placeholder="••••••••"
                className="w-full rounded-xl border border-dmg-line/25 bg-dmg-surface px-3.5 py-2.5 pr-12 text-sm text-dmg-text outline-none transition-all placeholder:text-dmg-subtle/75 focus:border-dmg-accent focus:ring-2 focus:ring-dmg-accent/25"
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                title={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-dmg-subtle transition-colors hover:text-dmg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-dmg-accent"
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {isRegistering && (
              <p className="mt-1.5 text-xs font-medium text-dmg-subtle">Use 8–128 characters.</p>
            )}
          </div>

          {errorMessage && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-sm font-medium text-dmg-text"
            >
              {errorMessage}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="rounded-xl border border-dmg-accent/30 bg-dmg-accent-soft/70 px-3.5 py-2.5 text-sm font-medium text-dmg-accent"
            >
              {notice}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="inline-flex w-full items-center justify-center rounded-xl bg-dmg-accent px-4 py-2.5 text-sm font-semibold text-dmg-accent-text shadow-md shadow-dmg-glow/20 transition-all hover:bg-dmg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dmg-accent focus-visible:ring-offset-2 focus-visible:ring-offset-dmg-surface disabled:cursor-not-allowed disabled:opacity-60"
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
