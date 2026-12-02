import { useState } from "react";
import { Cpu, Network } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import MetricCard from "../components/dashboard/MetricCard";
import BenchmarkComparison from "../components/dashboard/BenchmarkComparison";
import ResourceUtilizationChart, {
  RESOURCE_TIME_RANGES,
} from "../components/dashboard/ResourceUtilizationChart";
import WorkerTopology from "../components/dashboard/WorkerTopology";
import WorkerResourceCard from "../components/dashboard/WorkerResourceCard";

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
  performance: [
    { label: "Average inference latency", value: "142.6 ms", detail: "Illustrative demo data" },
    { label: "Throughput", value: "58.4 tokens/sec", detail: "Illustrative demo data" },
    { label: "Total inference requests", value: "1,248", detail: "Illustrative demo data" },
    { label: "Success rate", value: "98.4%", detail: "Illustrative demo data" },
  ],
  resources: {
    cluster: [
      { label: "Average CPU utilization", value: "64%", detail: "Static sample average" },
      { label: "Average RAM utilization", value: "72%", detail: "Static sample average" },
      { label: "Total RAM", value: "64 GB", detail: "Sample cluster capacity" },
      { label: "Used RAM", value: "46 GB", detail: "Sample cluster usage" },
    ],
    workers: [
      { id: "worker-01", status: "Active", cpu: 45, ram: 62 },
      { id: "worker-02", status: "Active", cpu: 72, ram: 81 },
      { id: "worker-03", status: "Inactive", cpu: 0, ram: 0 },
      { id: "worker-04", status: "Active", cpu: 58, ram: 67 },
    ],
  },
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
  const [selectedRange, setSelectedRange] = useState("1h");

  return (
    <div className="mx-auto w-full max-w-[1280px] px-5 py-10 sm:px-8 sm:py-14">
      <PageHeader
        eyebrow="Dashboard · Sample data"
        title="Cluster overview"
        description="A clear snapshot of cluster capacity and inference activity."
      />

      <div
        role="note"
        className="mb-9 rounded-2xl border border-dmg-accent/25 bg-dmg-accent-soft/65 px-4 py-3.5 text-sm leading-6 text-dmg-muted backdrop-blur-md"
      >
        <span className="font-display font-bold tracking-wide text-dmg-accent">DEMO DATA:</span>{" "}
        All worker and job counts below are illustrative only. They do not represent connected
        workers, live telemetry, or actual inference jobs.
      </div>

      <div className="space-y-10">
        <section aria-labelledby="cluster-overview-heading">
          <div className="mb-4 flex items-center gap-2.5">
            <Cpu size={17} className="text-dmg-accent" aria-hidden="true" />
            <h2
              id="cluster-overview-heading"
              className="font-display text-lg font-semibold tracking-tight text-dmg-text"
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
              className="font-display text-lg font-semibold tracking-tight text-dmg-text"
            >
              Inference overview
            </h2>
          </div>
          <MetricGrid metrics={sampleData.inference} />
        </section>

        <WorkerTopology />

        <section aria-labelledby="cluster-resources-heading">
          <div className="mb-4">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-dmg-accent">
              Demo data
            </p>
            <h2
              id="cluster-resources-heading"
              className="mt-2 font-display text-lg font-semibold tracking-tight text-dmg-text"
            >
              Cluster resource overview
            </h2>
            <p className="mt-2 text-sm leading-6 text-dmg-muted">
              Static illustrative values only; these are not actual measurements and will not
              update.
            </p>
          </div>
          <MetricGrid columns={4} metrics={sampleData.resources.cluster} />
        </section>

        <section aria-labelledby="worker-resources-heading">
          <div className="mb-4">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-dmg-accent">
              Sample data
            </p>
            <h2
              id="worker-resources-heading"
              className="mt-2 font-display text-lg font-semibold tracking-tight text-dmg-text"
            >
              Worker resource utilization
            </h2>
            <p className="mt-2 text-sm leading-6 text-dmg-muted">
              CPU and RAM indicators are static examples, not live worker readings.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {sampleData.resources.workers.map((worker) => (
              <WorkerResourceCard key={worker.id} {...worker} />
            ))}
          </div>
        </section>

        <section aria-labelledby="resource-charts-heading">
          <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-dmg-accent">
                Demo data
              </p>
              <h2
                id="resource-charts-heading"
                className="mt-2 font-display text-lg font-semibold tracking-tight text-dmg-text"
              >
                Resource utilization history
              </h2>
              <p className="mt-2 text-sm leading-6 text-dmg-muted">
                Deterministic local samples only; no live monitoring or API data.
              </p>
            </div>
            <div
              role="group"
              aria-label="Chart time range"
              className="dmg-card inline-flex max-w-full flex-wrap gap-1 rounded-xl p-1"
            >
              {RESOURCE_TIME_RANGES.map(({ id, label }) => {
                const isSelected = selectedRange === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedRange(id)}
                    className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                      isSelected
                        ? "bg-dmg-accent text-dmg-accent-text shadow-sm shadow-dmg-glow/20"
                        : "text-dmg-muted hover:bg-dmg-surface-alt hover:text-dmg-text"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <ResourceUtilizationChart metric="cpu" range={selectedRange} />
            <ResourceUtilizationChart metric="ram" range={selectedRange} />
          </div>
        </section>

        <section aria-labelledby="benchmark-performance-heading" className="space-y-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-dmg-accent">
              Demo data
            </p>
            <h2
              id="benchmark-performance-heading"
              className="mt-2 font-display text-lg font-semibold tracking-tight text-dmg-text"
            >
              Benchmark &amp; Performance
            </h2>
            <p className="mt-2 text-sm leading-6 text-dmg-muted">
              All performance values below are illustrative samples, not measurements from this
              project.
            </p>
          </div>

          <section aria-labelledby="inference-performance-heading">
            <h3
              id="inference-performance-heading"
              className="mb-4 font-display text-base font-semibold text-dmg-text"
            >
              Inference performance overview
            </h3>
            <MetricGrid columns={4} metrics={sampleData.performance} />
          </section>

          <BenchmarkComparison />
        </section>

        <section
          aria-labelledby="system-summary-heading"
          className="dmg-card rounded-2xl p-5 sm:p-7"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-dmg-accent">
                System summary
              </p>
              <h2
                id="system-summary-heading"
                className="mt-2 font-display text-lg font-semibold tracking-tight text-dmg-text"
              >
                Monitoring foundation
              </h2>
            </div>
            <p className="text-sm text-dmg-subtle">Live telemetry · Not available</p>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-dmg-line/15 bg-dmg-surface-alt/65 p-4">
              <h3 className="font-display text-sm font-semibold text-dmg-text">CPU &amp; memory</h3>
              <p className="mt-1.5 text-sm leading-6 text-dmg-muted">
                Live resource readings require connected telemetry; the dashboard values above are illustrative.
              </p>
            </div>
            <div className="rounded-xl border border-dmg-line/15 bg-dmg-surface-alt/65 p-4">
              <h3 className="font-display text-sm font-semibold text-dmg-text">Cluster topology</h3>
              <p className="mt-1.5 text-sm leading-6 text-dmg-muted">
                The diagram above shows illustrative worker relationships, not live connections.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
