import { BLOCK_PALETTE, type BlockColor } from '../domain/blockColors';
import { useId, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Block, GridPoint, Warehouse } from '../domain/types';

export interface BlueprintPath {
  points: GridPoint[];
  variant: 'route' | 'active' | 'done';
}

export interface BlueprintProps {
  warehouse: Warehouse;
  blocks: Block[];
  /** Blocks that hold at least one product. */
  stockedBlockIds?: Set<string>;
  /** Colour of each stocked block (blocks sharing a product share a colour). */
  blockColors?: Map<string, BlockColor>;
  /** Blocks picked to move together (drawn like the selected block, without handles). */
  groupIds?: Set<string>;
  selectedBlockId?: string | null;
  selectedPointId?: string | null;
  routeBlockIds?: Set<string>;
  currentBlockId?: string | null;
  completedBlockIds?: Set<string>;
  stopNumbers?: Map<string, number>;
  paths?: BlueprintPath[];
  /** Entrance/exit ids used by the active route, drawn emphasised. */
  activePointIds?: Set<string>;
  ghost?: { x: number; y: number; w: number; h: number; valid: boolean } | null;
  /** Extra outlines, e.g. the copy-block preview. */
  ghosts?: { x: number; y: number; w: number; h: number; valid: boolean }[] | null;
  /** Pixel size of one grid cell. */
  cellPx?: number;
  onCellDown?: (cell: GridPoint, e: ReactPointerEvent<SVGSVGElement>) => void;
  onCellMove?: (cell: GridPoint, e: ReactPointerEvent<SVGSVGElement>) => void;
  onCellUp?: (cell: GridPoint, e: ReactPointerEvent<SVGSVGElement>) => void;
  onBlockClick?: (block: Block) => void;
  cursor?: string;
  /** Layout editing is active: grid lines are drawn stronger. */
  editing?: boolean;
  children?: ReactNode;
}

const COLORS = {
  empty: { fill: '#ffffff', stroke: '#a1a1b3', text: '#52525e' },
  stocked: { fill: '#f1edff', stroke: '#7c5ce6', text: '#3b2179' },
  route: { fill: '#ede9fe', stroke: '#6d3fe0', text: '#3b2179' },
  done: { fill: '#e7f6ee', stroke: '#22a05a', text: '#14532d' },
  current: { fill: '#16a34a', stroke: '#166534', text: '#ffffff' },
};
/** Outgoing (dispatch) blocks, when they are not on a route. */
const OUTGOING = {
  empty: { fill: '#fffbeb', stroke: '#d97706', text: '#78350f' },
  stocked: { fill: '#fef3c7', stroke: '#d97706', text: '#78350f' },
};
const AMBER = '#d97706';
const FLOOR = '#ffffff';
const AISLE = '#f6efdc';
const WALL = '#3a3a46';
const BRAND = '#6d3fe0';

/** Ignores the compatibility mouse events (mousedown/mouseup/click) a touch produces right after it ends. */
function swallowGhostClicks() {
  const types = ['mousedown', 'mouseup', 'click'] as const;
  const done = () => {
    window.clearTimeout(timer);
    types.forEach((t) => document.removeEventListener(t, stop, true));
  };
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'click') done(); // the click ends the emulated sequence
  };
  types.forEach((t) => document.addEventListener(t, stop, true));
  const timer = window.setTimeout(done, 300);
}

export function Blueprint(props: BlueprintProps) {
  const { warehouse: w, blocks, cellPx = 32 } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/:/g, '');

  const toCell = (e: ReactPointerEvent<SVGSVGElement>): GridPoint => {
    const r = svgRef.current!.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * w.width);
    const y = Math.floor(((e.clientY - r.top) / r.height) * w.height);
    return { x: Math.max(0, Math.min(w.width - 1, x)), y: Math.max(0, Math.min(w.height - 1, y)) };
  };

  const cells = Object.entries(w.cells).map(([k, kind]) => {
    const [x, y] = k.split(',').map(Number);
    return { x, y, kind };
  });
  const editing = !!props.editing;

  return (
    <svg
      ref={svgRef}
      data-testid="blueprint"
      viewBox={`0 0 ${w.width} ${w.height}`}
      width={w.width * cellPx}
      height={w.height * cellPx}
      className="block max-w-none touch-none select-none"
      style={{ cursor: props.cursor }}
      onPointerDown={(e) => {
        if (!props.onCellDown) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        props.onCellDown(toCell(e), e);
      }}
      onPointerMove={(e) => props.onCellMove?.(toCell(e), e)}
      onPointerUp={(e) => {
        if (!props.onCellUp) return;
        // A tap can open a panel under the finger; the browser's follow-up mouse events would land on it.
        if (e.pointerType === 'touch') swallowGhostClicks();
        props.onCellUp(toCell(e), e);
      }}
    >
      <defs>
        <pattern id={`grid-${uid}`} width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M 1 0 L 0 0 0 1" fill="none" stroke={editing ? '#dcd6f2' : '#ececf3'} strokeWidth={editing ? 0.045 : 0.035} />
        </pattern>
        <pattern id={`grid5-${uid}`} width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M 5 0 L 0 0 0 5" fill="none" stroke={editing ? '#c4b8ee' : '#dcdce6'} strokeWidth={0.06} />
        </pattern>
        <pattern id={`wall-${uid}`} width="0.3" height="0.3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="0.3" height="0.3" fill={WALL} />
          <line x1="0" y1="0" x2="0" y2="0.3" stroke="#272731" strokeWidth="0.12" />
        </pattern>
      </defs>
      <rect width={w.width} height={w.height} fill={FLOOR} />
      {cells.map((c) =>
        c.kind === 'aisle' ? (
          <rect key={`${c.x},${c.y}`} x={c.x} y={c.y} width={1.002} height={1.002} fill={AISLE} />
        ) : (
          <rect key={`${c.x},${c.y}`} x={c.x} y={c.y} width={1.002} height={1.002} fill={`url(#wall-${uid})`} />
        ),
      )}
      <rect width={w.width} height={w.height} fill={`url(#grid-${uid})`} pointerEvents="none" />
      <rect width={w.width} height={w.height} fill={`url(#grid5-${uid})`} pointerEvents="none" />
      <rect
        x={0.03}
        y={0.03}
        width={w.width - 0.06}
        height={w.height - 0.06}
        fill="none"
        stroke={editing ? BRAND : '#71717f'}
        strokeOpacity={editing ? 0.55 : 1}
        strokeWidth={0.06}
        rx={0.08}
      />

      {(props.paths ?? []).map((p, i) =>
        p.points.length > 1 ? (
          <g key={i}>
            {p.variant !== 'done' && (
              <polyline
                points={p.points.map((pt) => `${pt.x + 0.5},${pt.y + 0.5}`).join(' ')}
                fill="none"
                stroke="#ffffff"
                strokeWidth={p.variant === 'active' ? 0.42 : 0.32}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.9}
              />
            )}
            <polyline
              points={p.points.map((pt) => `${pt.x + 0.5},${pt.y + 0.5}`).join(' ')}
              fill="none"
              stroke={p.variant === 'active' ? '#16a34a' : p.variant === 'done' ? '#a1a1b3' : '#7c5ce6'}
              strokeWidth={p.variant === 'active' ? 0.24 : 0.16}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={p.variant === 'active' ? '0.5 0.5' : p.variant === 'done' ? '0.18 0.2' : undefined}
              className={p.variant === 'active' ? 'path-march' : undefined}
              opacity={p.variant === 'done' ? 0.8 : 0.95}
            />
          </g>
        ) : null,
      )}

      {blocks.map((b) => {
        const isCurrent = props.currentBlockId === b.id;
        const state = isCurrent
          ? 'current'
          : props.completedBlockIds?.has(b.id)
            ? 'done'
            : props.routeBlockIds?.has(b.id)
              ? 'route'
              : props.stockedBlockIds?.has(b.id)
                ? 'stocked'
                : 'empty';
        const out = !!b.outgoing && (state === 'empty' || state === 'stocked');
        const own = state === 'stocked' ? props.blockColors?.get(b.id) : undefined;
        const c = own ?? (out ? OUTGOING[state as 'empty' | 'stocked'] : COLORS[state]);
        const single = props.selectedBlockId === b.id;
        const selected = single || !!props.groupIds?.has(b.id);
        const stop = props.stopNumbers?.get(b.id);
        const dim = props.routeBlockIds && state === 'empty';
        const fontSize = Math.min(0.72, Math.max(0.36, Math.min(b.w, b.h) * 0.42));
        const showFloors = b.h >= 2 || b.w >= 3;
        return (
          <g
            key={b.id}
            data-testid={`block-${b.code}`}
            data-state={state}
            data-outgoing={b.outgoing || undefined}
            data-color={own?.stroke}
            data-selected={selected || undefined}
            data-grouped={props.groupIds?.has(b.id) || undefined}
            onClick={props.onBlockClick ? () => props.onBlockClick!(b) : undefined}
            style={props.onBlockClick ? { cursor: 'pointer' } : undefined}
            opacity={dim ? 0.55 : 1}
          >
            {selected && (
              <rect
                x={b.x - 0.16}
                y={b.y - 0.16}
                width={b.w + 0.32}
                height={b.h + 0.32}
                rx={0.3}
                fill={BRAND}
                fillOpacity={0.1}
                stroke={BRAND}
                strokeOpacity={0.28}
                strokeWidth={0.18}
                pointerEvents="none"
              />
            )}
            <rect
              x={b.x + 0.07}
              y={b.y + 0.07}
              width={b.w - 0.14}
              height={b.h - 0.14}
              rx={0.16}
              fill={selected && state === 'empty' && !out ? '#faf8ff' : c.fill}
              stroke={selected ? BRAND : c.stroke}
              strokeWidth={selected ? 0.11 : state === 'empty' && !out ? 0.05 : 0.08}
              strokeDasharray={state === 'empty' && !selected && !out ? '0.18 0.12' : undefined}
            />
            {b.outgoing && (
              <g pointerEvents="none" aria-label="Outgoing block">
                <circle cx={b.x + b.w - 0.12} cy={b.y + 0.12} r={0.34} fill={AMBER} stroke="#fff" strokeWidth={0.07} />
                <path
                  d={`M ${b.x + b.w - 0.29} ${b.y + 0.12} h 0.3 m -0.12 -0.12 l 0.12 0.12 l -0.12 0.12`}
                  fill="none"
                  stroke="#fff"
                  strokeWidth={0.07}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            )}
            {isCurrent && (
              <rect x={b.x - 0.1} y={b.y - 0.1} width={b.w + 0.2} height={b.h + 0.2} rx={0.28} fill="none" stroke="#16a34a" strokeWidth={0.14} className="pulse-ring" />
            )}
            {single &&
              [
                [b.x + 0.07, b.y + 0.07],
                [b.x + b.w - 0.07, b.y + 0.07],
                [b.x + 0.07, b.y + b.h - 0.07],
                [b.x + b.w - 0.07, b.y + b.h - 0.07],
              ].map(([hx, hy], i) => (
                <rect key={i} x={hx - 0.11} y={hy - 0.11} width={0.22} height={0.22} rx={0.04} fill="#fff" stroke={BRAND} strokeWidth={0.06} pointerEvents="none" />
              ))}
            <text
              x={b.x + b.w / 2}
              y={b.y + b.h / 2 - (showFloors ? fontSize * 0.18 : 0)}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fontSize}
              fontWeight={700}
              letterSpacing={-0.01}
              fill={selected && state !== 'current' ? '#3b2179' : c.text}
              pointerEvents="none"
              style={{ fontFeatureSettings: '"tnum"' }}
            >
              {b.code}
            </text>
            {showFloors ? (
              <text
                x={b.x + b.w / 2}
                y={b.y + b.h / 2 + fontSize * 0.72}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={0.26}
                fontWeight={500}
                fill={c.text}
                opacity={0.7}
                pointerEvents="none"
              >
                {b.floors.length} {b.floors.length === 1 ? 'floor' : 'floors'}
              </text>
            ) : null}
            {stop !== undefined && (
              <g pointerEvents="none">
                <circle cx={b.x + 0.12} cy={b.y + 0.12} r={0.38} fill={isCurrent ? '#15803d' : state === 'done' ? '#22a05a' : '#5b2fc4'} stroke="#fff" strokeWidth={0.07} />
                <text x={b.x + 0.12} y={b.y + 0.135} textAnchor="middle" dominantBaseline="central" fontSize={0.38} fontWeight={700} fill="#fff">
                  {stop}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {w.points.map((p) => {
        const entrance = p.kind === 'entrance';
        const active = props.activePointIds?.has(p.id);
        const selected = props.selectedPointId === p.id;
        const color = entrance ? '#059669' : '#dc2626';
        return (
          <g key={p.id} data-testid={`point-${p.label}`} pointerEvents="none" opacity={props.activePointIds && !active ? 0.4 : 1}>
            {(selected || active) && (
              <rect x={p.x - 0.1} y={p.y - 0.1} width={1.2} height={1.2} rx={0.32} fill={selected ? BRAND : color} fillOpacity={0.16} stroke={selected ? BRAND : color} strokeOpacity={0.5} strokeWidth={0.07} />
            )}
            <rect x={p.x + 0.08} y={p.y + 0.08} width={0.84} height={0.84} rx={0.22} fill={color} stroke="#fff" strokeWidth={0.06} />
            <path
              d={entrance ? `M${p.x + 0.3} ${p.y + 0.36} L${p.x + 0.5} ${p.y + 0.22} L${p.x + 0.7} ${p.y + 0.36}` : `M${p.x + 0.3} ${p.y + 0.22} L${p.x + 0.5} ${p.y + 0.36} L${p.x + 0.7} ${p.y + 0.22}`}
              fill="none"
              stroke="#fff"
              strokeWidth={0.07}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.85}
            />
            <text x={p.x + 0.5} y={p.y + 0.62} textAnchor="middle" dominantBaseline="central" fontSize={0.26} fontWeight={800} letterSpacing={0.01} fill="#fff">
              {entrance ? 'IN' : 'OUT'}
            </text>
          </g>
        );
      })}

      {(props.ghosts ?? []).map((g, i) => (
        <rect
          key={`g${i}`}
          data-testid="copy-ghost"
          x={g.x + 0.07}
          y={g.y + 0.07}
          width={g.w - 0.14}
          height={g.h - 0.14}
          rx={0.16}
          fill={g.valid ? BRAND : '#ef4444'}
          fillOpacity={0.12}
          stroke={g.valid ? BRAND : '#dc2626'}
          strokeWidth={0.08}
          strokeDasharray="0.3 0.18"
          className="select-dash"
          pointerEvents="none"
        />
      ))}
      {props.ghost && (
        <rect
          x={props.ghost.x + 0.04}
          y={props.ghost.y + 0.04}
          width={props.ghost.w - 0.08}
          height={props.ghost.h - 0.08}
          rx={0.16}
          fill={props.ghost.valid ? BRAND : '#ef4444'}
          fillOpacity={0.18}
          stroke={props.ghost.valid ? BRAND : '#dc2626'}
          strokeWidth={0.08}
          strokeDasharray="0.3 0.18"
          pointerEvents="none"
        />
      )}
      {props.children}
    </svg>
  );
}

export type LegendItem = 'empty' | 'stocked' | 'colors' | 'outgoing' | 'selected' | 'route' | 'current' | 'done' | 'aisle' | 'wall' | 'points';

export function BlueprintLegend({ items, className }: { items: LegendItem[]; className?: string }) {
  const swatch = (fill: string, stroke: string, dashed = false) => (
    <span className="inline-block h-3 w-4 rounded-[3px]" style={{ background: fill, border: `1.5px ${dashed ? 'dashed' : 'solid'} ${stroke}` }} />
  );
  const map: Record<LegendItem, [ReactNode, string]> = {
    empty: [swatch(COLORS.empty.fill, COLORS.empty.stroke, true), 'Empty block'],
    stocked: [swatch(COLORS.stocked.fill, COLORS.stocked.stroke), 'Has stock'],
    colors: [
      <span key="c" className="flex gap-0.5">
        {BLOCK_PALETTE.slice(0, 3).map((p) => (
          <span key={p.stroke} className="inline-block h-3 w-3 rounded-[3px]" style={{ background: p.fill, border: `1.5px solid ${p.stroke}` }} />
        ))}
      </span>,
      'Same colour = same product',
    ],
    outgoing: [swatch(OUTGOING.stocked.fill, AMBER), 'Outgoing'],
    selected: [swatch('#f5f3ff', BRAND), 'Selected'],
    route: [swatch(COLORS.route.fill, COLORS.route.stroke), 'On route'],
    current: [swatch(COLORS.current.fill, COLORS.current.stroke), 'Current stop'],
    done: [swatch(COLORS.done.fill, COLORS.done.stroke), 'Completed'],
    aisle: [swatch(AISLE, '#e6d9b4'), 'Aisle'],
    wall: [swatch(WALL, '#272731'), 'Wall'],
    points: [
      <span key="p" className="flex gap-0.5">
        <span className="rounded-[3px] bg-emerald-600 px-1 text-[9px] font-bold leading-[14px] text-white">IN</span>
        <span className="rounded-[3px] bg-red-600 px-1 text-[9px] font-bold leading-[14px] text-white">OUT</span>
      </span>,
      'Entrance / exit',
    ],
  };
  return (
    <div className={className ?? 'flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600'}>
      {items.map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          {map[k][0]}
          {map[k][1]}
        </span>
      ))}
    </div>
  );
}
