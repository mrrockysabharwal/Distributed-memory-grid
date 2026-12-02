export default function PageHeader({ eyebrow, title, description, action }) {
  return (
    <div className="mb-10 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
      <div>
        {eyebrow && (
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-dmg-accent/25 bg-dmg-accent-soft/75 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-dmg-accent">
            <span className="h-1.5 w-1.5 rounded-full bg-dmg-accent" aria-hidden="true" />
            {eyebrow}
          </p>
        )}
        <h1 className="max-w-3xl font-display text-4xl font-bold leading-[1.08] tracking-[-0.03em] text-dmg-text sm:text-5xl">
          {title}
        </h1>
        {description && (
          <p className="mt-4 max-w-2xl text-base leading-7 text-dmg-muted">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}
