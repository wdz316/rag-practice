import { fill } from '@/domain/format';
import type { DimensionScore, DimensionId } from '@/types/player';

type RadarCopy = {
  scoredFull: string;
  scoredPartial: string;
  missing: string;
  missingJoin: string;
  listJoin: string;
  none: string;
  na: string;
};

type Props = {
  scores: Record<DimensionId, DimensionScore>;
  order: DimensionId[];
  /** Rendered pixel size of the square SVG. */
  size?: number;
  showLabels?: boolean;
  strokeWidth?: number;
  fillOpacity?: number;
  idPrefix?: string;
  /** Locale-specific axis wording; falls back to the domain's English label. */
  labels: Partial<Record<DimensionId, string>>;
  copy: RadarCopy;
};

const RINGS = [0.25, 0.5, 0.75, 1];

/**
 * Six-axis radar. A dimension without enough signal is drawn as a hollow
 * vertex, never as a zero: an absent answer is not the same as "no interest".
 */
export function RadarChart({
  scores,
  order,
  size = 380,
  showLabels = true,
  strokeWidth = 1.5,
  fillOpacity = 0.22,
  idPrefix = 'radar',
  labels,
  copy,
}: Props) {
  // The viewBox is wider than it is tall because labels sit outside the outer
  // ring; a 400x400 box clipped long labels such as COMPETITION on phone widths.
  const cx = 240;
  const cy = 206;
  const radius = showLabels ? 124 : 132;
  const labelOffset = 18;
  // Label-less renders (the hero signature) crop to the polygon so the shape fills
  // the panel; labelled renders need the extra margin for the axis text.
  const vbWidth = showLabels ? 468 : 2 * (radius + 8);
  const vbHeight = showLabels ? 344 : 2 * (radius + 8);
  const vbX = showLabels ? 6 : cx - radius - 8;
  const vbY = showLabels ? 40 : cy - radius - 8;
  const step = (Math.PI * 2) / order.length;

  const point = (index: number, ratio: number) => {
    const angle = -Math.PI / 2 + index * step;
    return [cx + Math.cos(angle) * radius * ratio, cy + Math.sin(angle) * radius * ratio] as const;
  };

  const vertices = order.map((dim, index) => {
    const entry = scores[dim];
    const ratio = entry?.score != null ? Math.max(0.04, entry.score / 100) : 0;
    const [x, y] = point(index, ratio);
    return { dim, entry, index, x, y, scored: entry?.score != null };
  });

  const scoredVertices = vertices.filter((v) => v.scored);
  const polygon = scoredVertices.map((v) => `${v.x.toFixed(1)},${v.y.toFixed(1)}`).join(' ');
  const labelOf = (v: (typeof vertices)[number]) => labels[v.dim] ?? v.entry?.label ?? v.dim;

  const missing = vertices
    .filter((v) => !v.scored)
    .map((v) => fill(copy.missing, { name: labelOf(v) }));
  const scoredList = scoredVertices
    .map((v) => `${labelOf(v)} ${v.entry?.score}`)
    .join(copy.listJoin);
  const ariaLabel =
    scoredVertices.length === 0
      ? copy.none
      : missing.length === 0
        ? fill(copy.scoredFull, { list: scoredList })
        : fill(copy.scoredPartial, { list: scoredList, missing: missing.join(copy.missingJoin) });

  return (
    <svg
      className="gi-radar"
      viewBox={`${vbX} ${vbY} ${vbWidth} ${vbHeight}`}
      width={size}
      height={Math.round((size * vbHeight) / vbWidth)}
      role="img"
      aria-label={ariaLabel}
      style={{ width: '100%', height: 'auto', maxWidth: size }}
    >
      <defs>
        <linearGradient id={`${idPrefix}-fill`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.55" />
          <stop offset="55%" stopColor="var(--accent-2)" stopOpacity="0.38" />
          <stop offset="100%" stopColor="var(--accent-3)" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id={`${idPrefix}-line`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--accent)" />
          <stop offset="100%" stopColor="var(--accent-2)" />
        </linearGradient>
        <filter id={`${idPrefix}-glow`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* grid rings */}
      {RINGS.map((ratio) => (
        <polygon
          key={ratio}
          points={order
            .map((_, index) => {
              const [x, y] = point(index, ratio);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ')}
          fill="none"
          stroke="var(--line)"
          strokeWidth={ratio === 1 ? 1 : 0.6}
        />
      ))}

      {/* axes */}
      {order.map((dim, index) => {
        const [x, y] = point(index, 1);
        return (
          <line
            key={dim}
            x1={cx}
            y1={cy}
            x2={x}
            y2={y}
            stroke="var(--line)"
            strokeWidth="0.6"
            strokeDasharray="2 4"
          />
        );
      })}

      {/* score area */}
      {scoredVertices.length >= 3 && (
        <polygon
          points={polygon}
          fill={`url(#${idPrefix}-fill)`}
          fillOpacity={fillOpacity + 0.3}
          stroke={`url(#${idPrefix}-line)`}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          filter={`url(#${idPrefix}-glow)`}
        />
      )}

      {/* vertices */}
      {vertices.map((v) => {
        if (!v.scored) {
          return (
            <g key={v.dim}>
              <circle
                cx={v.x}
                cy={v.y}
                r="4"
                fill="none"
                stroke="var(--warn)"
                strokeWidth="1"
                strokeDasharray="2 2"
                opacity="0.85"
              />
            </g>
          );
        }
        return (
          <g key={v.dim}>
            <circle cx={v.x} cy={v.y} r="3.4" fill="var(--accent)" />
            <circle cx={v.x} cy={v.y} r="7" fill="none" stroke="var(--accent)" strokeOpacity="0.35" />
          </g>
        );
      })}

      {/* axis labels */}
      {showLabels &&
        vertices.map((v) => {
          const angle = -Math.PI / 2 + v.index * step;
          const lx = cx + Math.cos(angle) * (radius + labelOffset);
          const ly = cy + Math.sin(angle) * (radius + labelOffset);
          const cos = Math.cos(angle);
          const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
          const dy = Math.sin(angle) > 0.6 ? 8 : Math.sin(angle) < -0.6 ? -2 : 4;
          return (
            <g key={`label-${v.dim}`}>
              <text
                x={lx}
                y={ly + dy}
                textAnchor={anchor}
                fill={v.scored ? 'var(--ink-dim)' : 'var(--ink-faint)'}
                fontFamily="var(--font-mono)"
                fontSize="12"
                letterSpacing="1.4"
              >
                {(labelOf(v)).toUpperCase()}
              </text>
              <text
                x={lx}
                y={ly + dy + 13}
                textAnchor={anchor}
                fill={v.scored ? 'var(--accent)' : 'var(--warn)'}
                fontFamily="var(--font-mono)"
                fontSize="11.5"
              >
                {v.scored ? v.entry?.score : copy.na}
              </text>
            </g>
          );
        })}
    </svg>
  );
}
