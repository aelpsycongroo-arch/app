import { blockColors } from '../domain/blockColors';
import { useEffect, useMemo, useRef, useState, type ComponentType, type PointerEvent as ReactPointerEvent } from 'react';
import { BlockPanel, deleteBlockWithConfirm } from '../components/BlockPanel';
import { Blueprint, BlueprintLegend } from '../components/Blueprint';
import { StockSummaryButton } from '../components/StockSummary';
import { ZoomPan } from '../components/ZoomPan';
import { useSheetKeyboard } from '../components/useSheetKeyboard';
import { askConfirm } from '../components/confirm';
import {
  IconAisle,
  IconArrowLeft,
  IconArrowRight,
  IconBlock,
  IconBox,
  IconEntrance,
  IconEraser,
  IconExit,
  IconLayers,
  IconMap,
  IconMove,
  IconPlus,
  IconPointer,
  IconSettings,
  IconSparkle,
  IconTrash,
  IconWall,
  IconX,
} from '../components/icons';
import { Button, Card, Dialog, Field, IconButton, Input, NumberInput, Segmented, Stat, cx, parseIntOr } from '../components/ui';
import { DEFAULT_FLOORS, MAX_FLOORS, defaultFloorsOf } from '../domain/sample';
import { blockContains, validateBlockRect } from '../domain/grid';
import type { AccessPoint, Block, GridPoint, Warehouse } from '../domain/types';
import { useActiveWarehouse, useStore } from '../store/useStore';
import { useUi } from '../store/ui';

type Tool = 'select' | 'group' | 'block' | 'aisle' | 'wall' | 'erase' | 'entrance' | 'exit';

const TOOLS: { id: Tool; label: string; short: string; key: string; hint: string; icon: ComponentType<{ size?: number; className?: string }> }[] = [
  { id: 'select', label: 'Select / Move', short: 'Select', key: 'V', icon: IconPointer, hint: 'Tap a block to open it. Drag blocks or entrance/exit markers to move them.' },
  {
    id: 'group',
    label: 'Move group',
    short: 'Group',
    key: 'G',
    icon: IconMove,
    hint: 'Tap blocks or drag a box around them, then drag one to move them all.',
  },
  { id: 'block', label: 'Add block', short: 'Block', key: 'B', icon: IconBlock, hint: 'Tap a cell to add a 1×1 block, or drag to draw a bigger one.' },
  { id: 'aisle', label: 'Add aisle', short: 'Aisle', key: 'A', icon: IconAisle, hint: 'Tap or drag to paint walking aisles.' },
  { id: 'wall', label: 'Wall / obstacle', short: 'Wall', key: 'W', icon: IconWall, hint: 'Tap or drag to paint walls and obstacles the route must avoid.' },
  { id: 'erase', label: 'Erase', short: 'Erase', key: 'E', icon: IconEraser, hint: 'Tap or drag to clear aisles and walls back to open floor.' },
  { id: 'entrance', label: 'Set entrance', short: 'Entrance', key: 'I', icon: IconEntrance, hint: 'Tap an open cell to add an entrance.' },
  { id: 'exit', label: 'Set exit', short: 'Exit', key: 'O', icon: IconExit, hint: 'Tap an open cell to add an exit.' },
];
const TOOL_GROUPS: Tool[][] = [['select', 'group'], ['block', 'aisle', 'wall', 'erase'], ['entrance', 'exit']];

type Drag =
  | { kind: 'move-block'; block: Block; offX: number; offY: number; moved: boolean }
  /** Group tool: drag picked blocks together; a tap without moving adds or removes `toggle`. */
  | { kind: 'move-group'; start: GridPoint; ids: string[]; toggle: string; moved: boolean }
  /** Group tool: a box dragged on the floor picks the blocks it touches. */
  | { kind: 'marquee'; start: GridPoint; end: GridPoint }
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
        className="num w-full"
      />
    </Field>
  );
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        createWarehouse(name, parseIntOr(w, 24), parseIntOr(h, 16), Math.min(MAX_FLOORS, Math.max(1, parseIntOr(floors, DEFAULT_FLOORS))));
        onCreated?.();
      }}
    >
      <Field label="Layout name">
        <Input value={name} onChange={(e) => setName(e.target.value)} aria-label="Layout name" />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        {num(w, setW, 'Width (cells)')}
        {num(h, setH, 'Height (cells)')}
        {num(floors, setFloors, 'Floors per new block', MAX_FLOORS)}
      </div>
      <p className="-mt-1 text-xs leading-relaxed text-slate-500">
        Every block you draw gets this many floors (shelf levels). You can still add or remove floors per block, and change it later in layout
        settings.
      </p>
      <Button type="submit" variant="primary" size="lg" icon={<IconPlus size={18} />}>
        {submitLabel}
      </Button>
    </form>
  );
}

function NewLayoutDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="New layout" description="A blank grid you draw blocks, aisles and doors on." onClose={onClose} ariaLabel="New layout">
      <NewLayoutForm submitLabel="Create layout" onCreated={onClose} />
    </Dialog>
  );
}

function Welcome() {
  const loadSample = useStore((s) => s.loadSample);
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-12 w-12 rounded-xl shadow-xs" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">Set up your warehouse</h1>
          <p className="mt-1 max-w-xl text-[15px] leading-relaxed text-slate-500">
            Draw a top-down blueprint of storage blocks, assign products to each block's floors, then import a picking list to get a walking
            route.
          </p>
        </div>
      </div>
      <ol className="mb-8 grid gap-2 text-sm sm:grid-cols-3">
        {[
          ['Draw the layout', 'Blocks, aisles, walls, doors', IconMap],
          ['Place stock', 'Products on block floors', IconBox],
          ['Pick efficiently', 'Imported lists become routes', IconLayers],
        ].map(([t, d, Icon], i) => {
          const I = Icon as typeof IconMap;
          return (
            <li key={i} className="flex items-center gap-3 rounded-xl border border-slate-200/90 bg-white px-3.5 py-3 shadow-xs">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                <I size={17} />
              </span>
              <span>
                <span className="block font-medium text-slate-900">
                  {i + 1}. {t as string}
                </span>
                <span className="text-xs text-slate-500">{d as string}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="grid gap-4 md:grid-cols-[1.25fr_1fr]">
        <Card title="Start with a blank layout" description="Set the grid size; you can resize it later.">
          <NewLayoutForm submitLabel="Create blank warehouse" />
        </Card>
        <Card title="Explore with sample data" description="See every feature with realistic data.">
          <p className="mb-5 text-sm leading-relaxed text-slate-600">
            Loads a 24×16 warehouse with blocks A–G, aisles, a wall, two entrances, an exit and 15 snack/drink products assigned to specific
            floors.
          </p>
          <Button variant="secondary" size="lg" className="w-full" icon={<IconSparkle size={18} />} onClick={() => loadSample()}>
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
  const [group, setGroup] = useState<Set<string>>(() => new Set());
  const [groupGhosts, setGroupGhosts] = useState<{ x: number; y: number; w: number; h: number; valid: boolean }[] | null>(null);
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

  /** Where the picked blocks would land after moving dx, dy (red where one does not fit). */
  const groupPreview = (ids: string[], dx: number, dy: number) => {
    const set = new Set(ids);
    const others = blocks.filter((b) => !set.has(b.id));
    return blocks
      .filter((b) => set.has(b.id))
      .map((b) => {
        const r = { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h };
        return { ...r, valid: !validateBlockRect(warehouse, others, r) };
      });
  };

  const nudgeGroup = (dx: number, dy: number) => {
    const err = store().moveBlocks([...group], dx, dy);
    if (err) toast(err, 'error');
  };

  // The group tool picks blocks; leaving it drops the picks. Entering it closes the block panel.
  useEffect(() => {
    if (tool === 'group') select(null);
    else setGroup(new Set());
  }, [tool]);

  const onDown = (c: GridPoint, e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    switch (tool) {
      case 'group': {
        const b = blockAt(c);
        if (b) {
          drag.current = { kind: 'move-group', start: c, ids: group.has(b.id) ? [...group] : [...group, b.id], toggle: b.id, moved: false };
          return;
        }
        drag.current = { kind: 'marquee', start: c, end: c };
        setGhost({ ...drawRect(c, c), valid: true });
        return;
      }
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
    setGroupGhosts(null);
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
    } else if (d.kind === 'move-group') {
      const dx = c.x - d.start.x;
      const dy = c.y - d.start.y;
      if (!d.moved && !dx && !dy) return;
      d.moved = true;
      setGroupGhosts(groupPreview(d.ids, dx, dy));
    } else if (d.kind === 'marquee') {
      d.end = c;
      setGhost({ ...drawRect(d.start, c), valid: true });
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
    setGroupGhosts(null);
    if (!d) return;
    if (d.kind === 'move-group') {
      if (!d.moved) {
        const next = new Set(group);
        if (next.has(d.toggle)) next.delete(d.toggle);
        else next.add(d.toggle);
        setGroup(next);
        return;
      }
      setGroup(new Set(d.ids));
      const err = store().moveBlocks(d.ids, c.x - d.start.x, c.y - d.start.y);
      if (err) toast(err, 'error');
      return;
    }
    if (d.kind === 'marquee') {
      const r = drawRect(d.start, d.end);
      const hit = blocks.filter((b) => b.x < r.x + r.w && r.x < b.x + b.w && b.y < r.y + r.h && r.y < b.y + b.h);
      if (hit.length) setGroup(new Set([...group, ...hit.map((b) => b.id)]));
      return;
    }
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
      const r = drawRect(d.start, d.end);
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

  const current = TOOLS.find((t) => t.id === tool)!;
  const panelOpen = !!(selectedBlock || selectedPoint);
  const editing = tool !== 'select';
  const showLegend = useUi((s) => s.showLegend);
  const colorBlocks = useUi((s) => s.colorBlocks);
  const colors = useMemo(() => (colorBlocks ? blockColors(blocks, inventory) : undefined), [colorBlocks, blocks, inventory]);

  const deleteSelected = () => {
    if (selectedBlock) void deleteBlockWithConfirm(selectedBlock, () => select(null));
    else if (selectedPoint) {
      store().removePoint(warehouse.id, selectedPoint.id);
      select(null);
    }
  };

  // Opening a layout (e.g. right after creating it) starts at the top of the page.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Keyboard shortcuts (desktop): tool letters, Esc back to Select, Delete removes the selection.
  const keyState = useRef({ deleteSelected, panelOpen, editing, nudgeGroup, grouped: group.size > 0 });
  keyState.current = { deleteSelected, panelOpen, editing, nudgeGroup, grouped: group.size > 0 };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest('input, textarea, select, [contenteditable], [role="dialog"], [role="alertdialog"]')) return;
      const k = keyState.current;
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (arrow && k.grouped) {
        e.preventDefault();
        k.nudgeGroup(arrow[0], arrow[1]);
        return;
      }
      if (e.key === 'Escape') {
        if (k.editing) setTool('select');
        else if (k.panelOpen) select(null);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && k.panelOpen) {
        e.preventDefault();
        k.deleteSelected();
        return;
      }
      const hit = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (hit) setTool(hit.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const entrances = warehouse.points.filter((p) => p.kind === 'entrance').length;
  const exits = warehouse.points.filter((p) => p.kind === 'exit').length;

  return (
    <div className="flex flex-col lg:h-[calc(100dvh-var(--header-h,0px))] lg:flex-row">
      <div className="flex h-[calc(100dvh-var(--header-h,0px)-var(--bottomnav-h,0px))] min-w-0 flex-none flex-col lg:h-auto lg:flex-1">
        {/* Map header: layout name + tools */}
        <div className="border-b border-slate-200/90 bg-white">
          <div className="hidden items-center gap-3 px-4 pt-3 lg:flex">
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[17px] font-semibold tracking-tight text-slate-900">{warehouse.name}</h1>
              <p className="num text-xs text-slate-500">
                {warehouse.width} × {warehouse.height} cells · {blocks.length} blocks · {entrances} entrance{entrances === 1 ? '' : 's'} · {exits} exit
                {exits === 1 ? '' : 's'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto px-2 py-2 scrollbar-none lg:px-4 lg:py-2.5" role="toolbar" aria-label="Map tools">
            {TOOL_GROUPS.map((group, gi) => (
              <div key={gi} className="flex shrink-0 items-center rounded-lg bg-slate-100 p-0.5 ring-1 ring-inset ring-slate-200/70">
                {group.map((id) => {
                  const t = TOOLS.find((x) => x.id === id)!;
                  const on = tool === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={on}
                      aria-label={t.label}
                      title={`${t.label} (${t.key})`}
                      onClick={() => setTool(t.id)}
                      className={cx(
                        'flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-sm font-medium transition-colors',
                        on
                          ? t.id === 'select'
                            ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                            : 'bg-brand-600 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-white/70 hover:text-slate-900',
                      )}
                    >
                      <t.icon size={17} />
                      <span className="hidden xl:inline">{t.short}</span>
                    </button>
                  );
                })}
              </div>
            ))}
            <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-1">
              <IconButton
                label="Delete selected"
                variant="dangerGhost"
                disabled={!selectedBlock && !selectedPoint}
                onClick={deleteSelected}
                className="disabled:!text-slate-300"
              >
                <IconTrash size={18} />
              </IconButton>
              <button
                type="button"
                onClick={() => setShowLayout(!showLayout)}
                aria-expanded={showLayout}
                title="Layout settings"
                className={cx(
                  'flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium ring-1 ring-inset transition-colors',
                  showLayout ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300/90 hover:bg-slate-50',
                )}
              >
                <IconSettings size={17} />
                <span className="hidden sm:inline">Layout</span>
              </button>
            </div>
          </div>
          {showLayout && <LayoutBar warehouse={warehouse} onClose={() => setShowLayout(false)} />}
        </div>

        {/* Mode strip: viewing vs editing */}
        <div
          className={cx(
            'flex items-center gap-2 border-b px-3 py-1.5 text-xs lg:px-4',
            editing ? 'border-brand-200 bg-brand-50 text-brand-900' : 'border-slate-200/90 bg-slate-50/80 text-slate-600',
          )}
          data-testid="map-mode"
          data-mode={editing ? 'edit' : 'select'}
        >
          <span
            className={cx(
              'flex h-5 shrink-0 items-center gap-1 rounded px-1.5 text-[10px] font-bold uppercase tracking-wider',
              editing ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 ring-1 ring-inset ring-slate-200',
            )}
          >
            {editing ? 'Editing' : 'Select'}
          </span>
          {editing && <strong className="shrink-0 font-semibold">{current.label}</strong>}
          <span className="min-w-0 truncate">
            {current.hint} <span className={editing ? 'text-brand-700/70' : 'text-slate-400'}>Pinch or scroll to zoom{editing ? ', two fingers to move the map' : ', drag empty floor to move it'}.</span>
          </span>
          {editing && (
            <button
              type="button"
              onClick={() => setTool('select')}
              className="ml-auto flex h-6 shrink-0 items-center gap-1 rounded-md bg-white px-2 text-xs font-semibold text-brand-700 shadow-xs ring-1 ring-brand-200 hover:bg-brand-100"
            >
              Done
            </button>
          )}
        </div>

        <div className={cx('relative flex min-h-0 flex-1 flex-col', editing && 'ring-2 ring-inset ring-brand-400/60')}>
          <ZoomPan
            className="min-h-0 flex-1"
            contentWidth={warehouse.width * CELL_PX}
            contentHeight={warehouse.height * CELL_PX}
            fitKey={warehouse.id}
            canPanAt={canPanAt}
            onPanTap={() => select(null)}
            onGestureStart={cancelDrag}
            overlay={
              <div data-zoompan-ui className="absolute left-2.5 top-2.5">
                <StockSummaryButton warehouse={warehouse} blocks={blocks} onPickBlock={(id) => select(id)} />
              </div>
            }
          >
            <div className="rounded-[3px] bg-white shadow-pop ring-1 ring-slate-300/70">
              <Blueprint
                warehouse={warehouse}
                blocks={blocks}
                stockedBlockIds={stocked}
                blockColors={colors}
                selectedBlockId={selectedBlockId}
                selectedPointId={selectedPointId}
                ghost={ghost}
                ghosts={groupGhosts ?? copyPreview}
                groupIds={tool === 'group' ? group : undefined}
                cellPx={CELL_PX}
                editing={editing}
                cursor={tool === 'select' ? 'default' : 'crosshair'}
                onCellDown={onDown}
                onCellMove={onMove}
                onCellUp={onUp}
              />
            </div>
          </ZoomPan>
          {tool === 'group' && (
            <GroupBar
              count={group.size}
              onNudge={nudgeGroup}
              onAll={() => setGroup(new Set(blocks.map((b) => b.id)))}
              onClear={() => setGroup(new Set())}
            />
          )}
        </div>
        {showLegend && (
          <div className="hidden border-t border-slate-200/90 bg-white px-4 py-2 lg:block">
            <BlueprintLegend items={['empty', colorBlocks ? 'colors' : 'stocked', 'outgoing', 'selected', 'aisle', 'wall', 'points']} />
          </div>
        )}
      </div>
      <aside
        ref={sheetRef}
        style={sheetStyle}
        className={cx(
          'w-full shrink-0 overflow-y-auto overscroll-contain border-slate-200/90 bg-white lg:static lg:max-h-none lg:w-[420px] lg:rounded-none lg:border-l lg:shadow-none xl:w-[440px]',
          panelOpen && 'anim-sheet fixed inset-x-0 bottom-[var(--bottomnav-h,0px)] z-30 max-h-[62dvh] rounded-t-2xl border-t shadow-sheet lg:animate-none',
        )}
      >
        {panelOpen && <div className="sticky top-0 z-20 mx-auto h-1 w-9 translate-y-1.5 rounded-full bg-slate-300 lg:hidden" />}
        {selectedBlock ? (
          <BlockPanel key={selectedBlock.id} block={selectedBlock} onClose={() => select(null)} onSelect={(id) => select(id)} />
        ) : selectedPoint ? (
          <PointPanel key={selectedPoint.id} warehouse={warehouse} point={selectedPoint} onClose={() => select(null)} />
        ) : (
          <Overview blocks={blocks} warehouse={warehouse} stocked={stocked} onPick={(id) => select(id)} />
        )}
      </aside>
    </div>
  );
}

function LayoutBar({ warehouse, onClose }: { warehouse: Warehouse; onClose: () => void }) {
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
    <div className="anim-fade border-t border-slate-100 bg-slate-50/70 px-3 py-3 lg:px-4" data-testid="layout-settings">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Layout settings</h2>
        <IconButton size="sm" label="Close layout settings" className="ml-auto" onClick={onClose}>
          <IconX size={16} />
        </IconButton>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Layout name" className="w-full sm:w-56">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => store().renameWarehouse(warehouse.id, name)}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </Field>
        <div className="flex items-end gap-2">
          <Field label="Grid width">
            <Input
              aria-label="Grid width"
              inputMode="numeric"
              value={wText}
              onFocus={(e) => e.currentTarget.select()}
              onChange={digits(setW)}
              onBlur={() => !wText.trim() && setW(String(warehouse.width))}
              className="num w-20"
            />
          </Field>
          <span className="pb-2 text-slate-400">×</span>
          <Field label="Grid height">
            <Input
              aria-label="Grid height"
              inputMode="numeric"
              value={hText}
              onFocus={(e) => e.currentTarget.select()}
              onChange={digits(setH)}
              onBlur={() => !hText.trim() && setH(String(warehouse.height))}
              className="num w-20"
            />
          </Field>
          <Button
            variant={dirtySize ? 'primary' : 'secondary'}
            disabled={!dirtySize}
            onClick={() => {
              const err = store().resizeWarehouse(warehouse.id, w, h);
              if (err) toast(err, 'error');
              else toast(`Grid resized to ${w}×${h}.`, 'success');
            }}
          >
            Resize grid
          </Button>
        </div>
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
            className="w-24"
          />
        </Field>
        <div className="ml-auto flex gap-2">
          <Button icon={<IconPlus size={16} />} onClick={() => setNewOpen(true)}>
            New layout
          </Button>
          {newOpen && <NewLayoutDialog onClose={() => setNewOpen(false)} />}
          <Button
            variant="danger"
            icon={<IconTrash size={16} />}
            onClick={async () => {
              const ok = await askConfirm({
                title: `Delete layout “${warehouse.name}”?`,
                message: 'All its blocks, stock assignments, picking lists and picking sessions will be permanently removed.',
                confirmLabel: 'Delete layout',
              });
              if (ok) store().deleteWarehouse(warehouse.id);
            }}
          >
            Delete layout
          </Button>
        </div>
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
  const inventory = useStore((s) => s.inventory);
  const [filter, setFilter] = useState<'all' | 'stocked' | 'empty'>('all');
  const sorted = [...blocks].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const unitsByBlock = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of inventory) m.set(r.blockId, (m.get(r.blockId) ?? 0) + r.quantity);
    return m;
  }, [inventory]);
  const units = blocks.reduce((t, b) => t + (unitsByBlock.get(b.id) ?? 0), 0);
  const stockedCount = blocks.filter((b) => stocked.has(b.id)).length;
  const shown = sorted.filter((b) => filter === 'all' || (filter === 'stocked') === stocked.has(b.id));
  const entrances = warehouse.points.filter((p) => p.kind === 'entrance').length;
  const exits = warehouse.points.filter((p) => p.kind === 'exit').length;
  return (
    <div className="p-4">
      <div className="mb-4">
        <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Layout overview</div>
        <h2 className="mt-0.5 text-base font-semibold tracking-tight text-slate-900">{warehouse.name}</h2>
        <p className="num text-sm text-slate-500">
          {warehouse.width}×{warehouse.height} grid · {entrances} entrance(s) · {exits} exit(s)
        </p>
      </div>
      <div className="mb-5 grid grid-cols-3 gap-2">
        <Stat label="Blocks" value={blocks.length} />
        <Stat label="Stocked" value={stockedCount} />
        <Stat label="Units" value={units.toLocaleString()} />
      </div>
      {sorted.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
          <IconBlock size={22} className="mx-auto mb-2 text-slate-400" />
          No blocks yet. Choose <strong className="font-semibold text-slate-700">Add block</strong> and drag on the grid.
        </div>
      ) : (
        <>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="text-[13px] font-semibold text-slate-800">Blocks</h3>
            <Segmented
              size="sm"
              className="ml-auto"
              value={filter}
              onChange={setFilter}
              ariaLabel="Filter blocks"
              options={[
                { id: 'all', label: 'All', count: blocks.length },
                { id: 'stocked', label: 'Stocked', count: stockedCount },
                { id: 'empty', label: 'Empty', count: blocks.length - stockedCount },
              ]}
            />
          </div>
          <ul className="grid grid-cols-2 gap-1.5">
            {shown.map((b) => {
              const u = unitsByBlock.get(b.id) ?? 0;
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => onPick(b.id)}
                    className="group flex w-full items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-sm transition-colors hover:border-brand-300 hover:bg-brand-50/60"
                  >
                    <span
                      className={cx(
                        'flex h-8 min-w-8 items-center justify-center rounded-md px-1 text-[13px] font-bold',
                        stocked.has(b.id) ? 'bg-brand-100 text-brand-800' : 'border border-dashed border-slate-300 bg-slate-50 text-slate-500',
                      )}
                    >
                      {b.code}
                    </span>
                    <span className="min-w-0 leading-tight">
                      <span className="block text-xs font-medium text-slate-800">Block {b.code}</span>
                      <span className="num block truncate text-[11px] text-slate-500">
                        {b.floors.length}F · {stocked.has(b.id) ? `${u.toLocaleString()} units` : 'empty'}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function PointPanel({ warehouse, point, onClose }: { warehouse: Warehouse; point: AccessPoint; onClose: () => void }) {
  const store = useStore.getState;
  const [label, setLabel] = useState(point.label);
  const entrance = point.kind === 'entrance';
  return (
    <div className="p-4">
      <div className="mb-4 flex items-start gap-3">
        <span className={cx('flex h-11 w-11 items-center justify-center rounded-xl text-white', entrance ? 'bg-emerald-600' : 'bg-red-600')}>
          {entrance ? <IconEntrance size={20} /> : <IconExit size={20} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Access point</div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900">{entrance ? 'Entrance' : 'Exit'}</h2>
        </div>
        <IconButton label="Close panel" onClick={onClose} className="-mr-1.5 -mt-1">
          <IconX size={18} />
        </IconButton>
      </div>
      <div className="flex flex-col gap-4">
        <Field label="Label">
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => store().updatePoint(warehouse.id, point.id, { label: label.trim() || point.label })}
          />
        </Field>
        <Field label="Type">
          <Segmented
            value={point.kind}
            onChange={(k) => store().updatePoint(warehouse.id, point.id, { kind: k })}
            ariaLabel="Type"
            className="w-full"
            options={[
              { id: 'entrance', label: 'Entrance', icon: <IconEntrance size={15} /> },
              { id: 'exit', label: 'Exit', icon: <IconExit size={15} /> },
            ]}
          />
        </Field>
        <p className="num rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 ring-1 ring-inset ring-slate-200/70">
          Column {point.x + 1}, row {point.y + 1}. Drag the marker with the Select tool to move it.
        </p>
        <Button
          variant="danger"
          icon={<IconTrash size={16} />}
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

/** Group tool: how many blocks are picked, arrows to move them a cell at a time, all / clear. */
function GroupBar({ count, onNudge, onAll, onClear }: { count: number; onNudge: (dx: number, dy: number) => void; onAll: () => void; onClear: () => void }) {
  const arrow = (label: string, dx: number, dy: number, icon: React.ReactNode) => (
    <IconButton label={label} disabled={!count} onClick={() => onNudge(dx, dy)} className="disabled:opacity-40">
      {icon}
    </IconButton>
  );
  return (
    <div
      className="absolute inset-x-2 bottom-2 z-10 flex items-center gap-1 rounded-xl bg-white/95 p-1.5 shadow-pop ring-1 ring-slate-200 backdrop-blur sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2"
      data-testid="group-bar"
    >
      <span className="num min-w-0 flex-1 whitespace-nowrap px-2 text-sm font-semibold text-slate-800 sm:flex-none" data-testid="group-count">
        {count} {count === 1 ? 'block' : 'blocks'}
      </span>
      {arrow('Move group left', -1, 0, <IconArrowLeft size={18} />)}
      {arrow('Move group up', 0, -1, <IconArrowLeft size={18} className="rotate-90" />)}
      {arrow('Move group down', 0, 1, <IconArrowRight size={18} className="rotate-90" />)}
      {arrow('Move group right', 1, 0, <IconArrowRight size={18} />)}
      <span className="mx-0.5 h-6 w-px bg-slate-200" />
      <Button size="sm" variant="ghost" onClick={onAll} aria-label="Pick all blocks">
        All
      </Button>
      <Button size="sm" variant="ghost" onClick={onClear} disabled={!count} aria-label="Clear picked blocks">
        Clear
      </Button>
    </div>
  );
}
