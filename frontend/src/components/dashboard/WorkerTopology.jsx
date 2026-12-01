import { Cpu, Network } from "lucide-react";

const sampleWorkers = [
  { id: "worker-01", status: "Active" },
  { id: "worker-02", status: "Active" },
  { id: "worker-03", status: "Inactive" },
  { id: "worker-04", status: "Active" },
];

function MasterController() {
  return (
    <article className="mx-auto flex w-full max-w-sm flex-wrap items-center gap-4 rounded-xl border border-dmg-accent/30 bg-dmg-accent-soft/50 p-4 sm:flex-nowrap sm:p-5">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-dmg-accent text-dmg-accent-text">
        <Network size={20} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold text-dmg-text">Master Controller</h3>
        <p className="mt-1 text-sm text-dmg-muted">Node ID: master-01</p>
      </div>
      <span className="order-3 ml-[60px] shrink-0 rounded-full border border-dmg-accent/20 bg-dmg-surface/70 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-dmg-accent sm:order-none sm:ml-0">
        DEMO / SAMPLE
      </span>
    </article>
  );
}

function WorkerNode({ id, status }) {
  const isActive = status === "Active";

  return (
    <article className="flex min-h-28 items-center gap-3 rounded-xl border border-dmg-line/15 bg-dmg-surface/80 p-3 backdrop-blur-md sm:p-5">
      <span
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${
          isActive ? "bg-dmg-accent-soft text-dmg-accent" : "bg-dmg-surface-alt text-dmg-subtle"
        } hidden sm:grid`}
      >
        <Cpu size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-dmg-subtle">
          Worker node
        </p>
        <h3 className="mt-1 whitespace-nowrap font-mono text-xs font-semibold text-dmg-text sm:text-sm">
          {id}
        </h3>
        <p
          className={`mt-2 inline-flex items-center gap-1.5 text-xs font-semibold ${
            isActive ? "text-dmg-accent" : "text-dmg-muted"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isActive ? "bg-dmg-accent" : "bg-dmg-indicator"
            }`}
            aria-hidden="true"
          />
          {status}
        </p>
      </div>
    </article>
  );
}

function Connector({ compact = false }) {
  return (
    <div
      aria-hidden="true"
      className={`text-dmg-accent/45 ${compact ? "h-9" : "h-12"}`}
    >
      <svg viewBox="0 0 100 48" preserveAspectRatio="none" className="h-full w-full">
        {compact ? (
          <path
            d="M50 0 V12 M50 12 H25 V48 M50 12 H75 V48 M50 12 V48"
            fill="none"
            stroke="currentColor"
            strokeDasharray="3 4"
            strokeLinecap="round"
            strokeWidth="1.5"
          />
        ) : (
          <path
            d="M50 0 V12 M12.5 12 H87.5 M12.5 12 V48 M37.5 12 V48 M62.5 12 V48 M87.5 12 V48"
            fill="none"
            stroke="currentColor"
            strokeDasharray="3 4"
            strokeLinecap="round"
            strokeWidth="1.5"
          />
        )}
      </svg>
    </div>
  );
}

export default function WorkerTopology() {
  return (
    <section
      aria-labelledby="worker-topology-heading"
      className="rounded-xl border border-dmg-line/15 bg-dmg-surface/75 p-5 backdrop-blur-md sm:p-7"
    >
      <div className="mb-7 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-dmg-accent">
            Demo data
          </p>
          <h2
            id="worker-topology-heading"
            className="mt-2 text-lg font-semibold tracking-tight text-dmg-text"
          >
            Worker topology
          </h2>
        </div>
        <p className="max-w-xl text-sm leading-6 text-dmg-muted">
          Dashed links are illustrative only and do not represent actual network connections.
        </p>
      </div>

      <div className="mx-auto max-w-5xl">
        <MasterController />

        <div className="lg:hidden">
          <Connector compact />
          <div className="grid grid-cols-2 gap-3">
            {sampleWorkers.slice(0, 2).map((worker) => (
              <WorkerNode key={worker.id} {...worker} />
            ))}
          </div>
          <Connector compact />
          <div className="grid grid-cols-2 gap-3">
            {sampleWorkers.slice(2).map((worker) => (
              <WorkerNode key={worker.id} {...worker} />
            ))}
          </div>
        </div>

        <div className="hidden lg:block">
          <Connector />
          <div className="grid grid-cols-4 gap-3">
            {sampleWorkers.map((worker) => (
              <WorkerNode key={worker.id} {...worker} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
