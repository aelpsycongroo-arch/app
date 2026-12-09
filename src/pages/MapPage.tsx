import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BlockPanel, deleteBlockWithConfirm } from '../components/BlockPanel';
import { Blueprint, BlueprintLegend } from '../components/Blueprint';
import { StockSummaryButton } from '../components/StockSummary';
import { ZoomPan } from '../components/ZoomPan';
import { useSheetKeyboard } from '../components/useSheetKeyboard';
import { Badge, Button, Card, Field, Input, NumberInput, Select, cx, parseIntOr } from '../components/ui';
import { DEFAULT_FLOORS, MAX_FLOORS, defaultFloorsOf } from '../domain/sample';
import { blockContains, validateBlockRect } from '../domain/grid';
import type { AccessPoint, Block, GridPoint, Warehouse } from '../domain/types';
import { useActiveWarehouse, useStore } from '../store/useStore';
import { useUi } from '../store/ui';

type Tool = 'select' | 'block' | 'aisle' | 'wall' | 'erase' | 'entrance' | 'exit';

const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: 'select', label: 'Select / Move', hint: 'Click a block to open it. Drag blocks or entrance/exit markers to move them.' },
  { id: 'block', label: 'Add block', hint: 'Drag a rectangle to draw a block, or click to drop a 2×2 block.' },
  { id: 'aisle', label: 'Add aisle', hint: 'Click or drag to paint walking aisles.' },
  { id: 'wall', label: 'Wall / obstacle', hint: 'Click or drag to paint walls and obstacles the route must avoid.' },
  { id: 'erase', label: 'Erase', hint: 'Click or drag to clear aisles and walls back to open floor.' },
  { id: 'entrance', label: 'Set entrance', hint: 'Click an open cell to add an entrance.' },
  { id: 'exit', label: 'Set exit', hint: 'Click an open cell to add an exit.' },
];

type Drag =
  | { kind: 'move-block'; block: Block; offX: number; offY: number; moved: boolean }
  | { kind: 'move-point'; point: AccessPoint; moved: boolean }
  | { kind: 'draw-block'; start: GridPoint; end: GridPoint }
  /** `pending`: a touch stroke's first cell, painted only once it is clearly not a two-finger pinch. */
  | { kind: 'paint'; pending: GridPoint | null }
  | { kind: 'place'; at: GridPoint };

/** Natural size of one grid cell in pixels; the viewport scales it. */
const CELL_PX = 32;

export function MapPage() {
  const warehouse = useActiveWarehouse();
  if (!warehouse) return <Welcome />;
  return <Editor key={warehouse.id} warehouse={warehouse} />;
}

function NewLayoutForm({ onCreated, submitLabel }: { onCreated?: () => void; submitLabel: string }) {
  const createWarehouse = useStore((s) => s.createWarehouse);
  const count = useStore((s) => s.warehouses.length);
  const [name, setName] = useState(count ? 'New warehouse' : 'Main Warehouse');
  const [w, setW] = useState('24');
  const [h, setH] = useState('16');
  const [floors, setFloors] = useState(String(DEFAULT_FLOORS));
  const num = (v: string, set: (v: string) => void, label: string, max?: number) => (
    <Field label={label}>
      <Input
        inputMode="numeric"
        value={v}
        aria-label={label}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(e.target.value.replace(/[^\d]/g, '').slice(0, max ? String(max).length : 3))}
        className="w-24"
      />
    </Field>
  );
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        createWarehouse(name, parseIntOr(w, 24), parseIntOr(h, 16), Math.min(MAX_FLOORS, Math.max(1, parseIntOr(floors, DEFAULT_FLOORS))));
        onCreated?.();
      }}
    >
      <Field label="Layout name">
        <Input value={name} onChange={(e) => setName(e.target.value)} aria-label="Layout name" />
      </Field>
      <div className="flex flex-wrap gap-3">
        {num(w, setW, 'Width (cells)')}
        {num(h, setH, 'Height (cells)')}
        {num(floors, setFloors, 'Floors per new block', MAX_FLOORS)}
      </div>
      <p className="-mt-1 text-xs text-slate-500">
        Every block you draw gets this many floors (shelf levels). You can still add or remove floors per block, and change it later under Layout.
      </p>
      <Button type="submit" variant="primary">
        {submitLabel}
      </Button>
    </form>
  );
}

function NewLayoutDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New layout"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">New layout</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-lg px-2 py-1 text-xl text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </div>
        <NewLayoutForm submitLabel="Create layout" onCreated={onClose} />
      </div>
    </div>
  );
}

function Welcome() {
  const loadSample = useStore((s) => s.loadSample);
  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6">
      <h1 className="mb-1 text-2xl font-bold">Set up your warehouse</h1>
      <p className="mb-6 text-slate-600">
        Draw a top-down blueprint of storage blocks, assign products to each block's floors, then import a picking list to get a walking route.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Start with a blank layout">
          <NewLayoutForm submitLabel="Create blank warehouse" />
        </Card>
        <Card title="Explore with sample data">
          <p className="mb-4 text-sm text-slate-600">
            Loads a 24×16 warehouse with blocks A–G, aisles, a wall, two entrances, an exit and 15 snack/drink products assigned to specific
            floors.
          </p>
          <Button variant="secondary" onClick={() => loadSample()}>
            Load sample warehouse
          </Button>
        </Card>
      </div>
    </div>
  );
}

function Editor({ warehouse }: { warehouse: Warehouse }) {
  const allBlocks = useStore((s) => s.blocks);
  const inventory = useStore((s) => s.inventory);
  const store = useStore.getState;
  const toast = useUi((s) => s.toast);
  const copyPreview = useUi((s) => s.copyPreview);
  const blocks = useMemo(() => allBlocks.filter((b) => b.warehouseId === warehouse.id), [allBlocks, warehouse.id]);
  const stocked = useMemo(() => new Set(inventory.filter((r) => r.quantity > 0).map((r) => r.blockId)), [inventory]);

  const [tool, setTool] = useState<Tool>('select');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; w: number; h: number; valid: boolean } | null>(null);
  const [showLayout, setShowLayout] = useState(false);
  const drag = useRef<Drag | null>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const sheetStyle = useSheetKeyboard(sheetRef, !!(selectedBlockId || selectedPointId));

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId) ?? null;
  const selectedPoint = warehouse.points.find((p) => p.id === selectedPointId) ?? null;
  const blockAt = (c: GridPoint) => blocks.find((b) => blockContains(b, c.x, c.y));
  const pointAt = (c: GridPoint) => warehouse.points.find((p) => p.x === c.x && p.y === c.y);

  const select = (blockId: string | null, pointId: string | null = null) => {
    setSelectedBlockId(blockId);
    setSelectedPointId(pointId);
  };

  const drawRect = (a: GridPoint, b: GridPoint) => {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return { x, y, w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 };
  };

  const paint = (c: GridPoint) => {
    const kind = tool === 'aisle' ? 'aisle' : tool === 'wall' ? 'wall' : null;
    store().paintCells(warehouse.id, [c], kind);
  };

  const onDown = (c: GridPoint, e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    switch (tool) {
      case 'select': {
        const p = pointAt(c);
        // Selection happens on release, so a two-finger pinch that starts on a block does not open its panel.
        if (p) {
          drag.current = { kind: 'move-point', point: p, moved: false };
          return;
        }
        const b = blockAt(c);
        if (b) {
          drag.current = { kind: 'move-block', block: b, offX: c.x - b.x, offY: c.y - b.y, moved: false };
          return;
        }
        select(null);
        return;
      }
      case 'block': {
        const existing = blockAt(c);
        if (existing) {
          select(existing.id);
          return;
        }
        drag.current = { kind: 'draw-block', start: c, end: c };
        const r = drawRect(c, c);
        setGhost({ ...r, valid: !validateBlockRect(warehouse, blocks, r) });
        return;
      }
      case 'aisle':
      case 'wall':
      case 'erase':
        if (e.pointerType === 'touch') drag.current = { kind: 'paint', pending: c };
        else {
          drag.current = { kind: 'paint', pending: null };
          paint(c);
        }
        return;
      case 'entrance':
      case 'exit':
        drag.current = { kind: 'place', at: c };
        return;
    }
  };

  /** A two-finger pinch started: drop whatever the first finger began. */
  const cancelDrag = () => {
    drag.current = null;
    setGhost(null);
  };

  /** With the Select tool, dragging on empty floor pans the map. */
  const canPanAt = (px: number, py: number) => {
    if (tool !== 'select') return false;
    const c = { x: Math.floor(px / CELL_PX), y: Math.floor(py / CELL_PX) };
    return !blockAt(c) && !pointAt(c);
  };

  const onMove = (c: GridPoint) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'paint') {
      if (d.pending) {
        if (d.pending.x === c.x && d.pending.y === c.y) return;
        paint(d.pending);
        d.pending = null;
      }
      paint(c);
    } else if (d.kind === 'draw-block') {
      d.end = c;
      const r = drawRect(d.start, c);
      setGhost({ ...r, valid: !validateBlockRect(warehouse, blocks, r) });
    } else if (d.kind === 'move-block') {
      const r = { x: c.x - d.offX, y: c.y - d.offY, w: d.block.w, h: d.block.h };
      if (!d.moved && r.x === d.block.x && r.y === d.block.y) return;
      d.moved = true;
      setGhost({ ...r, valid: !validateBlockRect(warehouse, blocks, r, d.block.id) });
    } else if (d.kind === 'move-point') {
      if (!d.moved && c.x === d.point.x && c.y === d.point.y) return;
      d.moved = true;
      setGhost({ x: c.x, y: c.y, w: 1, h: 1, valid: true });
    }
  };

  const onUp = (c: GridPoint) => {
    const d = drag.current;
    drag.current = null;
    setGhost(null);
    if (!d) return;
    if (d.kind === 'paint' && d.pending) paint(d.pending);
    else if (d.kind === 'place') {
      const kind = tool === 'exit' ? 'exit' : 'entrance';
      const err = store().addPoint(warehouse.id, kind, d.at);
      if (err) toast(err, 'error');
      else {
        const pts = store().warehouses.find((w) => w.id === warehouse.id)!.points;
        select(null, pts[pts.length - 1].id);
      }
    } else if (d.kind === 'draw-block') {
      let r = drawRect(d.start, d.end);
      if (r.w === 1 && r.h === 1) {
        const big = { ...r, w: 2, h: 2 };
        if (!validateBlockRect(warehouse, blocks, big)) r = big;
      }
      const res = store().addBlock(warehouse.id, r);
      if (res.error) toast(res.error, 'error');
      else {
        select(res.block!.id);
        toast(`Block ${res.block!.code} added with ${res.block!.floors.length} floor${res.block!.floors.length === 1 ? '' : 's'}.`, 'success');
      }
    } else if (d.kind === 'move-block') {
      select(d.block.id);
      if (d.moved) {
        const err = store().updateBlock(d.block.id, { x: c.x - d.offX, y: c.y - d.offY });
        if (err) toast(err, 'error');
      }
    } else if (d.kind === 'move-point') {
      select(null, d.point.id);
      if (d.moved) {
        const err = store().updatePoint(warehouse.id, d.point.id, { x: c.x, y: c.y });
        if (err) toast(err, 'error');
      }
    }
  };

  const hint = TOOLS.find((t) => t.id === tool)!.hint;
  const panelOpen = !!(selectedBlock || selectedPoint);

  return (
    <div className="flex flex-col lg:h-[calc(100dvh-var(--header-h,49px))] lg:flex-row">
      <div className="flex h-[calc(100dvh-var(--header-h,49px))] min-w-0 flex-none flex-col lg:h-auto lg:flex-1">
        <div className={cx(showLayout ? 'block' : 'hidden', 'lg:block')}>
          <LayoutBar warehouse={warehouse} />
        </div>
        <div
          className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 py-1.5 [scrollbar-width:none] lg:flex-wrap lg:px-3 lg:py-2"
          role="toolbar"
          aria-label="Map tools"
        >
          <button
            type="button"
            onClick={() => setShowLayout(!showLayout)}
            aria-expanded={showLayout}
            className={cx(
              'shrink-0 rounded-lg border px-2.5 py-1.5 text-sm font-medium lg:hidden',
              showLayout ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 bg-white text-slate-700',
            )}
          >
            ⚙ Layout
          </button>
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tool === t.id}
              onClick={() => setTool(t.id)}
              className={cx(
                'shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-sm font-medium lg:px-3',
                tool === t.id ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              {t.label}
            </button>
          ))}
          <Button
            variant="danger"
            className="shrink-0 whitespace-nowrap lg:ml-auto"
            disabled={!selectedBlock && !selectedPoint}
            onClick={() => {
              if (selectedBlock) deleteBlockWithConfirm(selectedBlock, () => select(null));
              else if (selectedPoint) {
                store().removePoint(warehouse.id, selectedPoint.id);
                select(null);
              }
            }}
          >
            Delete selected
          </Button>
        </div>
        <p className="truncate border-b border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-600 lg:whitespace-normal lg:py-1.5">
          {hint} <span className="text-slate-400">Pinch or scroll to zoom{tool === 'select' ? ', drag empty floor to move the map' : ', two fingers to move the map'}.</span>
        </p>
        <ZoomPan
          className="min-h-0 flex-1"
          contentWidth={warehouse.width * CELL_PX}
          contentHeight={warehouse.height * CELL_PX}
          fitKey={warehouse.id}
          canPanAt={canPanAt}
          onPanTap={() => select(null)}
          onGestureStart={cancelDrag}
          overlay={
            <div data-zoompan-ui className="absolute left-3 top-3">
              <StockSummaryButton warehouse={warehouse} blocks={blocks} onPickBlock={(id) => select(id)} />
            </div>
          }
        >
          <div className="rounded-md bg-white shadow-sm ring-1 ring-slate-200">
            <Blueprint
              warehouse={warehouse}
              blocks={blocks}
              stockedBlockIds={stocked}
              selectedBlockId={selectedBlockId}
              selectedPointId={selectedPointId}
              ghost={ghost}
              ghosts={copyPreview}
              cellPx={CELL_PX}
              cursor={tool === 'select' ? 'default' : 'crosshair'}
              onCellDown={onDown}
              onCellMove={onMove}
              onCellUp={onUp}
            />
          </div>
        </ZoomPan>
        <div className="hidden border-t border-slate-200 bg-white px-3 py-2 lg:block">
          <BlueprintLegend items={['empty', 'stocked', 'selected', 'aisle', 'wall', 'points']} />
        </div>
      </div>
      <aside
        ref={sheetRef}
        style={sheetStyle}
        className={cx(
          'w-full shrink-0 overflow-y-auto border-slate-200 bg-white lg:static lg:max-h-none lg:w-[440px] lg:rounded-none lg:border-l lg:shadow-none',
          panelOpen && 'fixed inset-x-0 bottom-0 z-30 max-h-[62dvh] rounded-t-2xl border-t shadow-[0_-10px_40px_rgba(15,23,42,0.25)]',
        )}
      >
        {panelOpen && <div className="sticky top-0 z-10 mx-auto h-1.5 w-10 translate-y-1.5 rounded-full bg-slate-300 lg:hidden" />}
        {selectedBlock ? (
          <BlockPanel key={selectedBlock.id} block={selectedBlock} onClose={() => select(null)} />
        ) : selectedPoint ? (
          <PointPanel key={selectedPoint.id} warehouse={warehouse} point={selectedPoint} onClose={() => select(null)} />
        ) : (
          <Overview blocks={blocks} warehouse={warehouse} stocked={stocked} onPick={(id) => select(id)} />
        )}
      </aside>
    </div>
  );
}

function LayoutBar({ warehouse }: { warehouse: Warehouse }) {
  const store = useStore.getState;
  const toast = useUi((s) => s.toast);
  const [wText, setW] = useState(String(warehouse.width));
  const [hText, setH] = useState(String(warehouse.height));
  const [name, setName] = useState(warehouse.name);
  const [newOpen, setNewOpen] = useState(false);
  const w = parseIntOr(wText, warehouse.width);
  const h = parseIntOr(hText, warehouse.height);
  const dirtySize = w !== warehouse.width || h !== warehouse.height;
  const digits = (set: (v: string) => void) => (e: { target: { value: string } }) => set(e.target.value.replace(/[^\d]/g, ''));
  return (
    <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 bg-white px-3 py-2">
      <Field label="Layout name">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => store().renameWarehouse(warehouse.id, name)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          className="w-48"
        />
      </Field>
      <Field label="Grid width">
        <Input
          aria-label="Grid width"
          inputMode="numeric"
          value={wText}
          onFocus={(e) => e.currentTarget.select()}
          onChange={digits(setW)}
          onBlur={() => !wText.trim() && setW(String(warehouse.width))}
          className="w-20"
        />
      </Field>
      <Field label="Grid height">
        <Input
          aria-label="Grid height"
          inputMode="numeric"
          value={hText}
          onFocus={(e) => e.currentTarget.select()}
          onChange={digits(setH)}
          onBlur={() => !hText.trim() && setH(String(warehouse.height))}
          className="w-20"
        />
      </Field>
      <Button
        disabled={!dirtySize}
        onClick={() => {
          const err = store().resizeWarehouse(warehouse.id, w, h);
          if (err) toast(err, 'error');
          else toast(`Grid resized to ${w}×${h}.`, 'success');
        }}
      >
        Resize grid
      </Button>
      <Field label="Floors per new block">
        <NumberInput
          aria-label="Floors per new block"
          min={1}
          max={MAX_FLOORS}
          value={defaultFloorsOf(warehouse)}
          onCommit={(n) => {
            const err = store().setDefaultFloors(warehouse.id, n);
            if (err) toast(err, 'error');
            else toast(`New blocks will get ${n} floor${n === 1 ? '' : 's'}.`, 'success');
          }}
          className="w-20"
        />
      </Field>
      <div className="ml-auto flex gap-2">
        <Button
          onClick={() => setNewOpen(true)}
        >
          New layout
        </Button>
        {newOpen && <NewLayoutDialog onClose={() => setNewOpen(false)} />}
        <Button
          variant="danger"
          onClick={() => {
            if (confirm(`Delete layout "${warehouse.name}" with all its blocks, stock assignments, picking lists and sessions?`)) {
              store().deleteWarehouse(warehouse.id);
            }
          }}
        >
          Delete layout
        </Button>
      </div>
    </div>
  );
}

function Overview({
  warehouse,
  blocks,
  stocked,
  onPick,
}: {
  warehouse: Warehouse;
  blocks: Block[];
  stocked: Set<string>;
  onPick: (id: string) => void;
}) {
  const sorted = [...blocks].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  return (
    <div className="p-4">
      <h2 className="text-lg font-semibold">{warehouse.name}</h2>
      <p className="mb-4 text-sm text-slate-600">
        {warehouse.width}×{warehouse.height} grid · {blocks.length} blocks · {warehouse.points.filter((p) => p.kind === 'entrance').length} entrance(s) ·{' '}
        {warehouse.points.filter((p) => p.kind === 'exit').length} exit(s)
      </p>
      {sorted.length === 0 ? (
        <p className="text-sm text-slate-500">No blocks yet. Choose “Add block” and drag on the grid.</p>
      ) : (
        <>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Blocks</h3>
          <ul className="grid grid-cols-2 gap-2">
            {sorted.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => onPick(b.id)}
                  className="flex w-full items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-left text-sm hover:border-indigo-400 hover:bg-indigo-50"
                >
                  <span className="font-semibold">Block {b.code}</span>
                  <span className="flex gap-1">
                    <Badge>{b.floors.length}F</Badge>
                    {stocked.has(b.id) ? <Badge tone="blue">stocked</Badge> : <Badge>empty</Badge>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function PointPanel({ warehouse, point, onClose }: { warehouse: Warehouse; point: AccessPoint; onClose: () => void }) {
  const store = useStore.getState;
  const [label, setLabel] = useState(point.label);
  return (
    <div className="p-4">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{point.kind === 'entrance' ? 'Entrance' : 'Exit'}</h2>
        <Button variant="ghost" onClick={onClose} aria-label="Close panel">
          ✕
        </Button>
      </div>
      <div className="flex flex-col gap-3">
        <Field label="Label">
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => store().updatePoint(warehouse.id, point.id, { label: label.trim() || point.label })}
          />
        </Field>
        <Field label="Type">
          <Select value={point.kind} onChange={(e) => store().updatePoint(warehouse.id, point.id, { kind: e.target.value as AccessPoint['kind'] })}>
            <option value="entrance">Entrance</option>
            <option value="exit">Exit</option>
          </Select>
        </Field>
        <p className="text-sm text-slate-600">
          Position: column {point.x + 1}, row {point.y + 1}. Drag the marker with the Select tool to move it.
        </p>
        <Button
          variant="danger"
          onClick={() => {
            store().removePoint(warehouse.id, point.id);
            onClose();
          }}
        >
          Remove {point.kind}
        </Button>
      </div>
    </div>
  );
}
