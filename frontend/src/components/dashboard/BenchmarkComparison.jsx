const models = [
  { name: "Llama 3.1 8B", latency: 148.6, throughput: 52.4, memory: 12.8 },
  { name: "Mistral 7B", latency: 132.4, throughput: 62.7, memory: 9.6 },
  { name: "Qwen 2.5 14B", latency: 221.7, throughput: 41.9, memory: 20.4 },
  { name: "Phi-3.5 Mini", latency: 104.8, throughput: 71.3, memory: 9.8 },
];

const numberFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const bestValues = {
  latency: Math.min(...models.map(({ latency }) => latency)),
  throughput: Math.max(...models.map(({ throughput }) => throughput)),
  memory: Math.min(...models.map(({ memory }) => memory)),
};

function ComparisonValue({ field, value, unit }) {
  const isBest = value === bestValues[field];

  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap tabular-nums">
      <span className={isBest ? "font-semibold text-dmg-accent" : "text-dmg-text"}>
        {numberFormatter.format(value)} {unit}
      </span>
      {isBest && (
        <span className="rounded-full border border-dmg-accent/25 bg-dmg-accent-soft px-2 py-0.5 text-[10px] font-bold text-dmg-accent">
          <span className="sr-only">, </span>
          Best sample
        </span>
      )}
    </span>
  );
}

export default function BenchmarkComparison() {
  return (
    <section
      aria-labelledby="model-comparison-heading"
      className="dmg-card overflow-hidden rounded-2xl p-4 sm:p-6"
    >
      <div className="mb-5">
        <h3
          id="model-comparison-heading"
          className="font-display text-base font-semibold text-dmg-text"
        >
          Model comparison
        </h3>
        <p className="mt-1.5 text-sm leading-6 text-dmg-muted">
          DEMO DATA — these illustrative figures are not benchmark results from this project.
        </p>
        <p className="mt-2 text-xs text-dmg-subtle sm:hidden">
          Scroll the table horizontally to view all columns.
        </p>
      </div>

      <div
        role="region"
        aria-label="Scrollable benchmark comparison table"
        tabIndex={0}
        className="min-w-0 overflow-x-auto rounded-xl border border-dmg-line/15"
      >
        <table className="w-full min-w-[720px] border-collapse text-left text-sm">
          <caption className="sr-only">
            Illustrative model performance comparison. No models have been benchmarked by this project.
          </caption>
          <thead>
            <tr className="border-b border-dmg-line/15 bg-dmg-surface-alt/70">
              <th scope="col" className="px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-dmg-muted">
                Model
              </th>
              <th scope="col" className="px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-dmg-muted">
                Average Latency (ms)
              </th>
              <th scope="col" className="px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-dmg-muted">
                Throughput (tokens/sec)
              </th>
              <th scope="col" className="px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-dmg-muted">
                Memory Usage (GB)
              </th>
              <th scope="col" className="px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-dmg-muted">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {models.map((model) => (
              <tr
                key={model.name}
                className="border-b border-dmg-line/10 transition-colors last:border-b-0 hover:bg-dmg-surface-alt/45"
              >
                <th scope="row" className="whitespace-nowrap px-4 py-4 font-display font-semibold text-dmg-text">
                  {model.name}
                </th>
                <td className="px-4 py-4">
                  <ComparisonValue field="latency" value={model.latency} unit="ms" />
                </td>
                <td className="px-4 py-4">
                  <ComparisonValue field="throughput" value={model.throughput} unit="tokens/sec" />
                </td>
                <td className="px-4 py-4">
                  <ComparisonValue field="memory" value={model.memory} unit="GB" />
                </td>
                <td className="px-4 py-4">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-dmg-line/15 bg-dmg-surface-alt px-2.5 py-1 text-xs font-medium text-dmg-muted">
                    <span className="h-1.5 w-1.5 rounded-full bg-dmg-indicator" aria-hidden="true" />
                    Demo
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
