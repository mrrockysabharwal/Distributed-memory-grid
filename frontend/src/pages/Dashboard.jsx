import { Cpu, Network } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import MetricCard from "../components/dashboard/MetricCard";

const sampleData = {
  cluster: {
    status: {
      label: "Overall cluster status",
      value: "Not connected",
      detail: "Backend connection unavailable",
    },
    workers: [
      { label: "Total workers", value: 8, detail: "Sample worker nodes" },
      { label: "Active workers", value: 6, detail: "Illustrative count only" },
      { label: "Inactive workers", value: 2, detail: "Illustrative count only" },
    ],
  },
  inference: [
    { label: "Total inference jobs", value: 24, detail: "Sample jobs" },
    { label: "Completed jobs", value: 18, detail: "Illustrative count only" },
    { label: "Pending jobs", value: 6, detail: "Illustrative count only" },
  ],
};

function MetricGrid({ metrics, columns = 3 }) {
  return (
    <div
      className={`grid gap-3 sm:grid-cols-2 ${
        columns === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"
      }`}
    >
      {metrics.map((metric) => (
        <MetricCard key={metric.label} {...metric} />
      ))}
    </div>
  );
}

export default function Dashboard() {
  return (
    <div className="mx-auto w-full max-w-[1280px] px-5 py-10 sm:px-8 sm:py-14">
      <PageHeader
        eyebrow="Dashboard · Sample data"
        title="Cluster overview"
        description="A clear snapshot of cluster capacity and inference activity."
      />

      <div
        role="note"
        className="mb-9 rounded-lg border border-dmg-accent/20 bg-dmg-accent-soft/50 px-4 py-3 text-sm leading-6 text-dmg-muted"
      >
        <span className="font-semibold text-dmg-accent">DEMO DATA:</span>{" "}
        All worker and job counts below are illustrative only. They do not represent connected
        workers, live telemetry, or actual inference jobs.
      </div>

      <div className="space-y-10">
        <section aria-labelledby="cluster-overview-heading">
          <div className="mb-4 flex items-center gap-2.5">
            <Cpu size={17} className="text-dmg-accent" aria-hidden="true" />
            <h2
              id="cluster-overview-heading"
              className="text-lg font-semibold tracking-tight text-dmg-text"
            >
              Cluster overview
            </h2>
          </div>
          <MetricGrid
            columns={4}
            metrics={[sampleData.cluster.status, ...sampleData.cluster.workers]}
          />
        </section>

        <section aria-labelledby="inference-overview-heading">
          <div className="mb-4 flex items-center gap-2.5">
            <Network size={17} className="text-dmg-accent" aria-hidden="true" />
            <h2
              id="inference-overview-heading"
              className="text-lg font-semibold tracking-tight text-dmg-text"
            >
              Inference overview
            </h2>
          </div>
          <MetricGrid metrics={sampleData.inference} />
        </section>

        <section
          aria-labelledby="system-summary-heading"
          className="rounded-xl border border-dmg-line/15 bg-dmg-surface/75 p-5 backdrop-blur-md sm:p-7"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-dmg-accent">
                System summary
              </p>
              <h2
                id="system-summary-heading"
                className="mt-2 text-lg font-semibold tracking-tight text-dmg-text"
              >
                Monitoring foundation
              </h2>
            </div>
            <p className="text-sm text-dmg-subtle">Future monitoring · Not available yet</p>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-dmg-line/10 bg-dmg-surface-alt/60 p-4">
              <h3 className="text-sm font-semibold text-dmg-text">CPU &amp; memory</h3>
              <p className="mt-1.5 text-sm leading-6 text-dmg-muted">
                Resource monitoring will be available when connected telemetry is implemented.
              </p>
            </div>
            <div className="rounded-lg border border-dmg-line/10 bg-dmg-surface-alt/60 p-4">
              <h3 className="text-sm font-semibold text-dmg-text">Cluster topology</h3>
              <p className="mt-1.5 text-sm leading-6 text-dmg-muted">
                Worker relationships and topology visualization are not available in this phase.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
