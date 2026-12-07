import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LogOut, Menu, Moon, Network, Sun, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { checkBackendHealth } from "../../services/health";
import NetworkBackground from "../common/NetworkBackground";

const navigation = [
  { label: "Overview", to: "/", end: true },
  { label: "Workers", to: "/workers" },
  { label: "Models", to: "/models" },
  { label: "Inference", to: "/inference" },
  { label: "Job History", to: "/jobs" },
];
const THEME_STORAGE_KEY = "dmg-theme-v2";

function Brand() {
  return (
    <div className="flex shrink-0 items-center gap-3">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-dmg-accent text-dmg-accent-text shadow-md shadow-dmg-glow/25 ring-1 ring-dmg-accent/30">
        <Network size={19} strokeWidth={2} />
      </span>
      <span className="leading-tight">
        <span className="block font-display text-base font-bold tracking-[0.14em] text-dmg-accent">
          DMG
        </span>
        <span className="mt-0.5 hidden text-xs font-medium text-dmg-subtle sm:block">
          Distributed Memory Grid
        </span>
      </span>
    </div>
  );
}

function NavigationLinks({ mobile = false, onNavigate }) {
  return (
    <nav
      aria-label="Main navigation"
      className={mobile ? "grid gap-1.5" : "hidden h-full items-center gap-1 lg:flex"}
    >
      {navigation.map(({ label, to, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `text-sm font-medium transition-all duration-150 ${
              mobile
                ? `rounded-xl px-3.5 py-3 ${
                    isActive
                      ? "bg-dmg-accent-soft font-semibold text-dmg-accent ring-1 ring-dmg-accent/25"
                      : "text-dmg-muted hover:bg-dmg-surface-alt hover:text-dmg-text"
                  }`
                : `flex h-10 items-center rounded-xl px-3.5 ${
                    isActive
                      ? "bg-dmg-accent-soft font-semibold text-dmg-accent ring-1 ring-dmg-accent/25 shadow-sm shadow-dmg-glow/10"
                      : "text-dmg-muted hover:bg-dmg-surface-alt/80 hover:text-dmg-text"
                  }`
            }`
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

function ClusterStatus({ status }) {
  const label = {
    checking: "Checking...",
    connected: "Connected",
    "not-connected": "Not connected",
  }[status];

  return (
    <div className="flex items-center gap-2 rounded-xl border border-dmg-line/20 bg-dmg-surface-alt/70 px-3 py-2">
      <span className="h-2 w-2 rounded-full bg-dmg-indicator" aria-hidden="true" />
      <span className="text-xs font-semibold text-dmg-muted">{label}</span>
    </div>
  );
}

function ThemeToggle({ theme, onToggle }) {
  const isDark = theme === "dark";
  const label = isDark ? "Switch to light theme" : "Switch to dark theme";
  const Icon = isDark ? Sun : Moon;

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      title={label}
      className="inline-flex h-10 items-center gap-2 rounded-xl border border-dmg-line/25 bg-dmg-surface/90 px-3.5 text-sm font-semibold text-dmg-text shadow-sm transition-all duration-150 hover:border-dmg-accent/50 hover:bg-dmg-accent-soft/70 hover:text-dmg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dmg-accent"
    >
      <Icon size={15} strokeWidth={2} className="text-dmg-accent" />
      <span className="hidden sm:inline">{isDark ? "Dark" : "Light"}</span>
    </button>
  );
}

export default function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, logout } = useAuth();
  const isDashboard = pathname === "/";
  const [connectionStatus, setConnectionStatus] = useState(
    isAuthenticated ? "checking" : "not-connected",
  );
  const healthCheckRef = useRef(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState(() =>
    localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark",
  );

  useEffect(() => {
    if (!isAuthenticated) {
      healthCheckRef.current = null;
      setConnectionStatus("not-connected");
      return undefined;
    }

    let active = true;
    setConnectionStatus("checking");
    healthCheckRef.current ??= checkBackendHealth();
    healthCheckRef.current.then((isConnected) => {
      if (active) {
        setConnectionStatus(isConnected ? "connected" : "not-connected");
      }
    });

    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#050c08" : "#f5fbf7");
  }, [theme]);

  function toggleTheme() {
    setTheme((currentTheme) => (currentTheme === "light" ? "dark" : "light"));
  }

  function handleLogout() {
    logout();
    setMobileMenuOpen(false);
    navigate("/login", { replace: true });
  }

  return (
    <>
      <NetworkBackground />
      <div className="relative z-10 flex min-h-screen flex-col text-dmg-text">
        <header className="sticky top-0 z-30 border-b border-dmg-line/15 bg-dmg-surface/80 backdrop-blur-xl">
          <div className="mx-auto flex h-[76px] max-w-[1440px] items-center justify-between gap-5 px-5 sm:px-8">
            <div className="flex h-full items-center gap-6 xl:gap-9">
              <Brand />
              <NavigationLinks />
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <div className="hidden md:block">
                <ClusterStatus status={connectionStatus} />
              </div>
              <ThemeToggle theme={theme} onToggle={toggleTheme} />
              {isAuthenticated && (
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Log out"
                  title="Log out"
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-dmg-line/25 bg-dmg-surface/90 px-3 text-sm font-semibold text-dmg-text shadow-sm transition-all duration-150 hover:border-dmg-accent/50 hover:bg-dmg-accent-soft/70 hover:text-dmg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dmg-accent"
                >
                  <LogOut size={15} strokeWidth={2} className="text-dmg-accent" />
                  <span className="hidden sm:inline">Log out</span>
                </button>
              )}
              <button
                type="button"
                aria-label={mobileMenuOpen ? "Close navigation" : "Open navigation"}
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((open) => !open)}
                className="grid h-10 w-10 place-items-center rounded-xl border border-dmg-line/25 bg-dmg-surface/90 text-dmg-text transition-colors hover:border-dmg-accent/50 hover:text-dmg-accent lg:hidden"
              >
                {mobileMenuOpen ? <X size={17} /> : <Menu size={17} />}
              </button>
            </div>
          </div>
          {mobileMenuOpen && (
            <div className="border-t border-dmg-line/15 bg-dmg-surface/95 px-5 py-4 shadow-lg backdrop-blur-xl sm:px-8 lg:hidden">
              <div className="mx-auto max-w-[1440px]">
                <NavigationLinks mobile onNavigate={() => setMobileMenuOpen(false)} />
                <div className="mt-3 md:hidden">
                  <ClusterStatus status={connectionStatus} />
                </div>
              </div>
            </div>
          )}
        </header>

        <main
          className={
            isDashboard
              ? "w-full flex-1"
              : "mx-auto w-full max-w-[1280px] flex-1 px-5 py-11 sm:px-8 sm:py-14"
          }
        >
          <Outlet />
        </main>
        <footer className="mx-auto w-full max-w-[1280px] border-t border-dmg-line/15 px-5 py-6 text-sm text-dmg-subtle sm:px-8">
          <span className="font-display font-semibold text-dmg-accent">DMG</span>
          <span className="px-2 text-dmg-accent/60">·</span>
          Distributed Memory Grid
        </footer>
      </div>
    </>
  );
}
