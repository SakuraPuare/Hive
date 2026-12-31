import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Hand-drawn inline SVG illustrations for the public docs page.
 *
 * Color rule: every shape uses `fill="currentColor"` / `stroke="currentColor"`
 * inside a group that sets an M3 token class (`text-md-primary`,
 * `text-md-primary-container`, `text-md-outline-variant`, ...). That keeps the
 * diagrams correct in both light and dark themes and under every theme color,
 * with zero hard-coded hex/rgb values.
 */

/** Pointy-top hexagon vertex list around (cx, cy) with circumradius r. */
function hexPoints(cx: number, cy: number, r: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const angle = (Math.PI / 180) * (60 * i - 30);
    return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
  }).join(' ');
}

const HERO_R = 30;
const HERO_CELLS: { x: number; y: number; row: number; col: number }[] = (() => {
  const cells: { x: number; y: number; row: number; col: number }[] = [];
  for (let row = 0; row < 5; row += 1) {
    const cy = 55 + row * 51;
    const offset = row % 2 === 0 ? 0 : 29.5;
    for (let col = 0; col < 6; col += 1) {
      cells.push({ x: 65 + col * 59 + offset, y: cy, row, col });
    }
  }
  return cells;
})();

const HERO_SOFT: Record<string, true> = { '0-4': true, '1-1': true, '2-4': true, '3-3': true };
function heroCell(row: number, col: number): { x: number; y: number } {
  const cell = HERO_CELLS.find((c) => c.row === row && c.col === col);
  return cell ? { x: cell.x, y: cell.y } : { x: 220, y: 160 };
}
const HERO_ACCENT: Record<string, { x: number; y: number }> = {
  '1-3': heroCell(1, 3),
  '2-2': heroCell(2, 2),
  '3-1': heroCell(3, 1),
};
const HERO_SOFT_NODE = { x: 301, y: 55 };
const HERO_LINKS: [{ x: number; y: number }, { x: number; y: number }][] = [
  [HERO_ACCENT['2-2'], HERO_ACCENT['1-3']],
  [HERO_ACCENT['2-2'], HERO_ACCENT['3-1']],
  [HERO_ACCENT['1-3'], HERO_SOFT_NODE],
];

interface HeroNetworkIllustrationProps {
  className?: string;
  label: string;
}

/** Decorative honeycomb + node-network hero graphic. */
export function HeroNetworkIllustration({ className, label }: HeroNetworkIllustrationProps) {
  return (
    <svg
      viewBox="0 0 440 320"
      role="img"
      aria-label={label}
      className={cn('h-auto w-full font-sans', className)}
    >
      {/* Faint honeycomb lattice */}
      <g fill="none" stroke="currentColor" strokeWidth="1" className="text-md-outline-variant">
        {HERO_CELLS.map((c) => (
          <polygon key={`${c.row}-${c.col}`} points={hexPoints(c.x, c.y, HERO_R)} />
        ))}
      </g>

      {/* Tinted cells */}
      <g fill="currentColor" className="text-md-primary-container">
        {HERO_CELLS.filter((c) => HERO_SOFT[`${c.row}-${c.col}`]).map((c) => (
          <polygon key={`soft-${c.row}-${c.col}`} points={hexPoints(c.x, c.y, HERO_R - 1)} />
        ))}
      </g>

      {/* Node links */}
      <g fill="none" stroke="currentColor" strokeWidth="1.75" className="text-md-primary" opacity="0.55">
        {HERO_LINKS.map(([a, b], i) => (
          <line
            key={`link-${i}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            strokeDasharray={i === 1 ? '4 5' : undefined}
          />
        ))}
      </g>

      {/* Linked node markers */}
      <g fill="currentColor" className="text-md-primary">
        {Object.values(HERO_ACCENT).map((p) => (
          <g key={`${p.x}-${p.y}`}>
            <circle cx={p.x} cy={p.y} r="10" opacity="0.22" />
            <circle cx={p.x} cy={p.y} r="5" />
          </g>
        ))}
      </g>

      {/* Central hive badge */}
      <g transform="translate(220 160)">
        <g className="text-md-primary" fill="currentColor">
          <polygon points={hexPoints(0, 0, 46)} />
        </g>
        <g className="text-md-on-primary" stroke="currentColor" fill="none" strokeWidth="2">
          <polygon points={hexPoints(0, 0, 26)} />
        </g>
        <g className="text-md-on-primary" fill="currentColor">
          <circle cx="0" cy="-26" r="3.5" />
          <circle cx="22.5" cy="13" r="3.5" />
          <circle cx="-22.5" cy="13" r="3.5" />
          <circle cx="0" cy="0" r="4.5" />
        </g>
      </g>
    </svg>
  );
}

/** Split a step title on " / " into at most two centered lines. */
function titleLines(title: string): string[] {
  const parts = title.split(' / ');
  return parts.length > 1 ? [parts[0], parts.slice(1).join(' / ')] : [title];
}

interface FlowDiagramProps {
  steps: { title: string }[];
  ariaLabel: string;
  className?: string;
}

/**
 * Overview flow: user → portal → order → subscription/device → client/gateway → nodes.
 * Six equal cards laid out horizontally; the wrapper scrolls on narrow screens.
 */
export function FlowDiagram({ steps, ariaLabel, className }: FlowDiagramProps) {
  const items = steps.slice(0, 6);
  const nodeW = 120;
  const gap = 12;
  const startX = 12;
  const width = startX * 2 + items.length * nodeW + (items.length - 1) * gap;
  return (
    <svg
      viewBox={`0 0 ${width} 148`}
      role="img"
      aria-label={ariaLabel}
      className={cn('h-auto w-full font-sans', className)}
    >
      {/* Connectors */}
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-md-outline">
        {items.slice(0, -1).map((_, i) => {
          const x1 = startX + i * (nodeW + gap) + nodeW + 3;
          const x2 = startX + (i + 1) * (nodeW + gap) - 4;
          return (
            <g key={`arrow-${i}`}>
              <line x1={x1} y1={80} x2={x2} y2={80} />
              <polyline points={`${x2 - 6},74 ${x2},80 ${x2 - 6},86`} />
            </g>
          );
        })}
      </g>

      {items.map((step, i) => {
        const x = startX + i * (nodeW + gap);
        const cx = x + nodeW / 2;
        const lines = titleLines(step.title);
        return (
          <g key={step.title}>
            <rect
              x={x}
              y={28}
              width={nodeW}
              height={104}
              rx={18}
              fill="currentColor"
              className="text-md-surface-container-high"
            />
            <rect
              x={x + 0.75}
              y={28.75}
              width={nodeW - 1.5}
              height={102.5}
              rx={17.5}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="text-md-outline-variant"
            />
            <g className="text-md-primary" fill="currentColor">
              <circle cx={cx} cy={54} r={13} />
            </g>
            <text
              x={cx}
              y={58}
              textAnchor="middle"
              fontSize="12"
              fontWeight="700"
              fill="currentColor"
              className="text-md-on-primary"
            >
              {i + 1}
            </text>
            {lines.length === 1 ? (
              <text
                x={cx}
                y={96}
                textAnchor="middle"
                fontSize="12.5"
                fontWeight="600"
                fill="currentColor"
                className="text-md-on-surface"
              >
                {lines[0]}
              </text>
            ) : (
              <>
                <text
                  x={cx}
                  y={86}
                  textAnchor="middle"
                  fontSize="12.5"
                  fontWeight="600"
                  fill="currentColor"
                  className="text-md-on-surface"
                >
                  {lines[0]}
                </text>
                <text
                  x={cx}
                  y={106}
                  textAnchor="middle"
                  fontSize="12.5"
                  fontWeight="600"
                  fill="currentColor"
                  className="text-md-on-surface"
                >
                  {lines[1]}
                </text>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

interface StepDiagramProps {
  steps: { title: string }[];
  ariaLabel: string;
  className?: string;
}

/**
 * Small 3-step "copy link → import into client → refresh" diagram used in the
 * subscription section. Generic enough for any 3–4 short step titles.
 */
export function StepDiagram({ steps, ariaLabel, className }: StepDiagramProps) {
  const items = steps.slice(0, 4);
  const nodeW = 188;
  const gap = 42;
  const startX = 16;
  const height = 112;
  const width = startX * 2 + items.length * nodeW + (items.length - 1) * gap;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className={cn('h-auto w-full font-sans', className)}
    >
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-md-outline">
        {items.slice(0, -1).map((_, i) => {
          const x1 = startX + i * (nodeW + gap) + nodeW + 4;
          const x2 = startX + (i + 1) * (nodeW + gap) - 6;
          return (
            <g key={`step-arrow-${i}`}>
              <line x1={x1} y1={60} x2={x2} y2={60} />
              <polyline points={`${x2 - 6},54 ${x2},60 ${x2 - 6},66`} />
            </g>
          );
        })}
      </g>

      {items.map((step, i) => {
        const x = startX + i * (nodeW + gap);
        const cx = x + nodeW / 2;
        return (
          <g key={step.title}>
            <rect
              x={x}
              y={12}
              width={nodeW}
              height={88}
              rx={18}
              fill="currentColor"
              className="text-md-surface-container-high"
            />
            <rect
              x={x + 0.75}
              y={12.75}
              width={nodeW - 1.5}
              height={86.5}
              rx={17.5}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="text-md-outline-variant"
            />
            <g className="text-md-primary" fill="currentColor">
              <circle cx={cx} cy={40} r={13} />
            </g>
            <text
              x={cx}
              y={44}
              textAnchor="middle"
              fontSize="12"
              fontWeight="700"
              fill="currentColor"
              className="text-md-on-primary"
            >
              {i + 1}
            </text>
            <text
              x={cx}
              y={78}
              textAnchor="middle"
              fontSize="12.5"
              fontWeight="600"
              fill="currentColor"
              className="text-md-on-surface"
            >
              {step.title}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

interface DeviceLifecycleDiagramProps {
  steps: string[];
  ariaLabel: string;
  className?: string;
}

/** Claim lifecycle: boot code → portal code → device listed → manage → subscription. */
export function DeviceLifecycleDiagram({ steps, ariaLabel, className }: DeviceLifecycleDiagramProps) {
  const items = steps.slice(0, 5);
  const nodeW = 168;
  const gap = 26;
  const startX = 18;
  const height = 128;
  const width = startX * 2 + items.length * nodeW + (items.length - 1) * gap;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      className={cn('h-auto w-full font-sans', className)}
    >
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-md-outline">
        {items.slice(0, -1).map((_, i) => {
          const x1 = startX + i * (nodeW + gap) + nodeW + 3;
          const x2 = startX + (i + 1) * (nodeW + gap) - 4;
          return (
            <g key={`life-arrow-${i}`}>
              <line x1={x1} y1={64} x2={x2} y2={64} />
              <polyline points={`${x2 - 6},58 ${x2},64 ${x2 - 6},70`} />
            </g>
          );
        })}
      </g>

      {items.map((label, i) => {
        const x = startX + i * (nodeW + gap);
        const cx = x + nodeW / 2;
        return (
          <g key={label}>
            <rect
              x={x}
              y={14}
              width={nodeW}
              height={100}
              rx={18}
              fill="currentColor"
              className="text-md-surface-container-high"
            />
            <rect
              x={x + 0.75}
              y={14.75}
              width={nodeW - 1.5}
              height={98.5}
              rx={17.5}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="text-md-outline-variant"
            />
            <g className="text-md-primary" fill="currentColor">
              <circle cx={cx} cy={44} r={13} />
            </g>
            <text
              x={cx}
              y={48}
              textAnchor="middle"
              fontSize="12"
              fontWeight="700"
              fill="currentColor"
              className="text-md-on-primary"
            >
              {i + 1}
            </text>
            <text
              x={cx}
              y={86}
              textAnchor="middle"
              fontSize="12"
              fontWeight="600"
              fill="currentColor"
              className="text-md-on-surface"
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
