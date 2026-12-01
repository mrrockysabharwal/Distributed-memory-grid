const resources = [
  { key: "cpu", label: "CPU utilization" },
  { key: "ram", label: "RAM utilization" },
];

export default function WorkerResourceCard({ id, status, cpu, ram }) {
  const isInactive = status === "Inactive";

  return (
    <article
      aria-labelledby={`${id}-resource-heading`}
      className="rounded-xl border border-dmg-line/15 bg-dmg-surface/75 p-5 backdrop-blur-md sm:p-6"
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-dmg-subtle">
            Sample worker
          </p>
          <h3
            id={`${id}-resource-heading`}
            className="mt-1 font-mono text-base font-semibold text-dmg-text"
          >
            {id}
          </h3>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
            isInactive
              ? "bg-dmg-surface-alt text-dmg-muted"
              : "bg-dmg-accent-soft text-dmg-accent"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isInactive ? "bg-dmg-indicator" : "bg-dmg-accent"
            }`}
            aria-hidden="true"
          />
          {status}
        </span>
      </header>

      <div className="mt-6 space-y-5">
        {resources.map(({ key, label }) => {
          const value = key === "cpu" ? cpu : ram;

          return (
            <div key={key}>
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-sm font-medium text-dmg-muted">{label}</p>
                <p className="text-sm font-semibold tabular-nums text-dmg-text">{value}%</p>
              </div>
              <div
                role="progressbar"
                aria-label={`${label} sample value for ${id}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={value}
                aria-valuetext={`${value}% illustrative sample value`}
                className="h-2 overflow-hidden rounded-full bg-dmg-surface-alt"
              >
                <div
                  className={`h-full rounded-full ${
                    isInactive ? "bg-dmg-indicator" : "bg-dmg-accent"
                  }`}
                  style={{ width: `${value}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <p className={`mt-5 border-t border-dmg-line/10 pt-4 text-xs leading-5 ${isInactive ? "text-dmg-muted" : "text-dmg-subtle"}`}>
        {isInactive
          ? "Inactive — zeroes are sample placeholders, not live readings."
          : "Static illustrative values · not live readings"}
      </p>
    </article>
  );
}
