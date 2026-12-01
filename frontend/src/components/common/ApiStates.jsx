export function ApiLoadingState({ label = "Loading..." }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 rounded-xl border border-dmg-line/15 bg-dmg-surface px-4 py-4 text-sm text-dmg-muted"
    >
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-dmg-accent/25 border-t-dmg-accent"
      />
      {label}
    </div>
  );
}

export function ApiErrorState({ message, onRetry }) {
  return (
    <div
      role="alert"
      aria-live="assertive"
      className="rounded-xl border border-dmg-line/20 bg-dmg-surface px-5 py-5"
    >
      <h2 className="text-sm font-semibold text-dmg-text">Unable to load this data</h2>
      <p className="mt-1.5 text-sm leading-6 text-dmg-muted">
        {message || "The request could not be completed. Please try again."}
      </p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 rounded-lg bg-dmg-accent px-3.5 py-2 text-sm font-semibold text-dmg-accent-text transition-colors hover:bg-dmg-accent-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dmg-accent"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function ApiEmptyState({
  title = "No data available",
  description = "There is nothing to show here yet.",
}) {
  return (
    <div
      role="status"
      className="rounded-xl border border-dmg-line/15 bg-dmg-surface px-5 py-8 text-center"
    >
      <h2 className="text-sm font-semibold text-dmg-text">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-dmg-muted">
        {description}
      </p>
    </div>
  );
}
