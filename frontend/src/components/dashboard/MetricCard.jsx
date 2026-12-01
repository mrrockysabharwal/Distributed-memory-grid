export default function MetricCard({ label, value, detail }) {
  return (
    <article className="flex min-h-32 flex-col justify-between gap-5 rounded-xl border border-dmg-line/15 bg-dmg-surface/75 p-5 backdrop-blur-md sm:p-6">
      <div>
        <p className="text-sm font-semibold text-dmg-muted">{label}</p>
        <p className="mt-1.5 text-2xl font-semibold tracking-tight text-dmg-text">{value}</p>
      </div>
      <p className="text-sm leading-6 text-dmg-subtle">{detail}</p>
    </article>
  );
}
