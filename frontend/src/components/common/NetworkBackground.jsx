const nodes = [
  [190, 160],
  [310, 235],
  [440, 130],
  [520, 285],
  [660, 150],
  [790, 250],
  [900, 120],
  [250, 410],
  [420, 470],
  [650, 430],
  [820, 500],
  [1030, 360],
  [1040, 540],
  [110, 340],
  [570, 70],
  [730, 80],
];

const links = [
  [0, 1],
  [0, 13],
  [1, 2],
  [1, 3],
  [1, 7],
  [2, 3],
  [2, 14],
  [2, 4],
  [3, 4],
  [3, 8],
  [3, 9],
  [4, 5],
  [4, 14],
  [4, 15],
  [5, 6],
  [5, 9],
  [5, 10],
  [5, 11],
  [6, 15],
  [7, 8],
  [8, 9],
  [9, 10],
  [9, 11],
  [10, 11],
  [10, 12],
  [11, 12],
  [13, 1],
  [14, 15],
];

const activeFlowLinks = [0, 3, 7, 11, 16, 20, 22, 25];

export default function NetworkBackground() {
  return (
    <div
      aria-hidden="true"
      className="network-background pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Flowing emerald aurora blobs */}
      <div className="aurora-blob aurora-blob-1" />
      <div className="aurora-blob aurora-blob-2" />
      <div className="aurora-blob aurora-blob-3" />

      {/* Subtle panning geometric grid */}
      <div className="bg-grid-flow absolute inset-0" />

      {/* Soft top atmospheric wash */}
      <div className="network-wash absolute inset-0" />

      {/* Living distributed memory mesh */}
      <svg
        viewBox="0 0 1200 620"
        preserveAspectRatio="xMidYMid slice"
        className="network-lines absolute -left-[7.5%] -top-[7.5%] h-[115%] w-[115%] text-dmg-accent"
      >
        <defs>
          <radialGradient id="dmg-node-halo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgb(var(--dmg-glow))" stopOpacity="0.45" />
            <stop offset="100%" stopColor="rgb(var(--dmg-glow))" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g fill="none" stroke="currentColor" strokeWidth="1.2">
          {links.map(([from, to], idx) => (
            <line
              key={`${from}-${to}`}
              x1={nodes[from][0]}
              y1={nodes[from][1]}
              x2={nodes[to][0]}
              y2={nodes[to][1]}
              strokeOpacity={idx % 3 === 0 ? 0.5 : 0.3}
            />
          ))}
        </g>

        <g fill="none" stroke="rgb(var(--dmg-glow))" strokeWidth="1.8" strokeLinecap="round">
          {activeFlowLinks.map((linkIndex, idx) => {
            const [from, to] = links[linkIndex];
            return (
              <line
                key={`flow-${from}-${to}`}
                className="network-flow-link"
                x1={nodes[from][0]}
                y1={nodes[from][1]}
                x2={nodes[to][0]}
                y2={nodes[to][1]}
                style={{ animationDelay: `${idx * -1.1}s` }}
              />
            );
          })}
        </g>

        <g>
          {nodes.map(([cx, cy], index) => {
            const isMajor = index % 4 === 0;
            return (
              <g key={`${cx}-${cy}`}>
                {isMajor && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={16}
                    fill="url(#dmg-node-halo)"
                    className="network-node"
                    style={{ animationDelay: `${(index % 6) * 0.45}s` }}
                  />
                )}
                <circle
                  className="network-node"
                  cx={cx}
                  cy={cy}
                  r={isMajor ? 4.2 : 2.5}
                  fill="currentColor"
                  style={{ animationDelay: `${(index % 6) * 0.45}s` }}
                />
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
