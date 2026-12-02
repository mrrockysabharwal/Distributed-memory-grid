export const RESOURCE_TIME_RANGES = [
  { id: "1h", label: "1 Hour" },
  { id: "6h", label: "6 Hours" },
  { id: "24h", label: "24 Hours" },
];

const sampleSeries = {
  cpu: {
    title: "CPU Utilization (%)",
    ranges: {
      "1h": [
        { time: "08:00", value: 49 },
        { time: "08:10", value: 52 },
        { time: "08:20", value: 50 },
        { time: "08:30", value: 57 },
        { time: "08:40", value: 55 },
        { time: "08:50", value: 61 },
        { time: "09:00", value: 64 },
      ],
      "6h": [
        { time: "03:00", value: 42 },
        { time: "04:00", value: 44 },
        { time: "05:00", value: 51 },
        { time: "06:00", value: 55 },
        { time: "07:00", value: 52 },
        { time: "08:00", value: 61 },
        { time: "09:00", value: 64 },
      ],
      "24h": [
        { time: "00:00", value: 38 },
        { time: "04:00", value: 43 },
        { time: "08:00", value: 47 },
        { time: "12:00", value: 55 },
        { time: "16:00", value: 50 },
        { time: "20:00", value: 59 },
        { time: "23:59", value: 64 },
      ],
    },
  },
  ram: {
    title: "RAM Utilization (%)",
    ranges: {
      "1h": [
        { time: "08:00", value: 68 },
        { time: "08:10", value: 69 },
        { time: "08:20", value: 70 },
        { time: "08:30", value: 70 },
        { time: "08:40", value: 71 },
        { time: "08:50", value: 72 },
        { time: "09:00", value: 72 },
      ],
      "6h": [
        { time: "03:00", value: 66 },
        { time: "04:00", value: 67 },
        { time: "05:00", value: 69 },
        { time: "06:00", value: 70 },
        { time: "07:00", value: 68 },
        { time: "08:00", value: 71 },
        { time: "09:00", value: 72 },
      ],
      "24h": [
        { time: "00:00", value: 61 },
        { time: "04:00", value: 63 },
        { time: "08:00", value: 64 },
        { time: "12:00", value: 68 },
        { time: "16:00", value: 66 },
        { time: "20:00", value: 70 },
        { time: "23:59", value: 72 },
      ],
    },
  },
};

const plot = { left: 0, right: 100, top: 4, bottom: 96 };
const yTicks = [100, 50, 0];

function getX(index, count) {
  return plot.left + (index / (count - 1)) * (plot.right - plot.left);
}

function getY(value) {
  return plot.bottom - (value / 100) * (plot.bottom - plot.top);
}

export default function ResourceUtilizationChart({ metric, range }) {
  const series = sampleSeries[metric];
  const points = series.ranges[range];
  const rangeLabel = RESOURCE_TIME_RANGES.find(({ id }) => id === range).label;
  const linePoints = points
    .map(({ value }, index) => `${getX(index, points.length)},${getY(value)}`)
    .join(" ");
  const areaPoints = `${plot.left},${plot.bottom} ${linePoints} ${plot.right},${plot.bottom}`;
  const gradientId = `${metric}-area-gradient`;

  return (
    <article className="dmg-card dmg-card-interactive min-w-0 rounded-2xl p-4 sm:p-6">
      <header className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
        <h3
          id={`${metric}-utilization-chart-heading`}
          className="font-display text-base font-semibold text-dmg-text"
        >
          {series.title}
        </h3>
        <p className="inline-flex w-fit items-center rounded-full border border-dmg-line/15 bg-dmg-surface-alt/75 px-2.5 py-0.5 text-xs font-medium text-dmg-muted">
          {rangeLabel} · sample series
        </p>
      </header>

      <div className="mt-5 flex">
        <div
          aria-hidden="true"
          className="flex h-40 w-8 shrink-0 flex-col justify-between py-0.5 font-mono text-[10px] leading-none tabular-nums text-dmg-subtle"
        >
          {yTicks.map((tick) => (
            <span key={tick}>{tick}</span>
          ))}
        </div>
        <svg
          role="img"
          aria-labelledby={`${metric}-utilization-chart-heading`}
          aria-describedby={`${metric}-utilization-chart-description`}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="h-40 min-w-0 flex-1 overflow-visible"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgb(var(--dmg-glow))" stopOpacity="0.28" />
              <stop offset="100%" stopColor="rgb(var(--dmg-glow))" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          <desc id={`${metric}-utilization-chart-description`}>
            Static illustrative sample data. Focus or hover a point for its time and percentage.
          </desc>

          {yTicks.map((tick) => {
            const y = getY(tick);
            return (
              <line
                key={tick}
                x1={plot.left}
                x2={plot.right}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeDasharray="1 1.5"
                strokeWidth="0.6"
                className="text-dmg-line/30"
              />
            );
          })}

          <polygon points={areaPoints} fill={`url(#${gradientId})`} />

          <polyline
            points={linePoints}
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.5"
            vectorEffect="non-scaling-stroke"
            className="text-dmg-accent"
          />

          {points.map(({ time, value }, index) => {
            const x = getX(index, points.length);
            const y = getY(value);
            const tooltip = `${time} · ${value}% ${metric.toUpperCase()} sample`;

            return (
              <circle
                key={time}
                cx={x}
                cy={y}
                r="2"
                fill="rgb(var(--dmg-surface))"
                stroke="currentColor"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
                tabIndex="0"
                aria-label={tooltip}
                className="cursor-pointer text-dmg-accent transition-transform focus:outline-none"
              >
                <title>{tooltip}</title>
              </circle>
            );
          })}
        </svg>
      </div>

      <div
        aria-hidden="true"
        className="ml-8 mt-2.5 flex justify-between font-mono text-[10px] leading-none tabular-nums text-dmg-subtle"
      >
        {points.map(({ time }) => (
          <span key={time}>{time}</span>
        ))}
      </div>

      <ul className="sr-only">
        {points.map(({ time, value }) => (
          <li key={time}>
            {time}: {value}% {metric.toUpperCase()} sample
          </li>
        ))}
      </ul>
    </article>
  );
}
