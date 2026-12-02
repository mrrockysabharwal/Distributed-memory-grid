export default function MetricCard({ label, value, detail }) {
  return (
    <article className="dmg-card dmg-card-interactive flex min-h-32 flex-col justify-between gap-5 rounded-2xl p-5 sm:p-6">
      <div>
        <p className="text-sm font-semibold text-dmg-muted">{label}</p>
        <p className="mt-2 font-display text-2xl font-bold tracking-tight tabular-nums text-dmg-text sm:text-[1.75rem]">
          {value}
        </p>
      </div>
      <p className="text-sm leading-6 text-dmg-subtle">{detail}</p>
    </article>
  );
}
