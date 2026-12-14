import { useEffect, useMemo, useState } from "react";
import { validateBlockRect } from "../domain/grid";
import { ProductPicker } from './ProductPicker';
import { floorLabel, locationCode, sortFloors } from "../domain/location";
import {
  MAX_PACK_SIZE,
  packSizeOf,
  packTotal,
  splitPacks,
} from "../domain/packs";
import type { Block, Floor, InventoryRecord, Product } from "../domain/types";
import { MAX_COPIES, useStore } from "../store/useStore";
import { useUi } from "../store/ui";
import { askConfirm } from "./confirm";
import {
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconCopy,
  IconFit,
  IconInfo,
  IconLayers,
  IconPencil,
  IconPlus,
  IconTrash,
  IconTruck,
  IconX,
} from "./icons";
import {
  Button,
  Code,
  Field,
  IconButton,
  Input,
  NumberInput,
  Section,
  Segmented,
  cx,
} from "./ui";

export async function deleteBlockWithConfirm(block: Block, after: () => void) {
  const stock = useStore
    .getState()
    .inventory.filter((r) => r.blockId === block.id).length;
  const ok = await askConfirm({
    title: `Delete block ${block.code}?`,
    message: stock
      ? `Its ${stock} product assignment(s) will also be removed. This cannot be undone.`
      : "The block and its floors will be removed from the layout.",
    confirmLabel: "Delete block",
  });
  if (!ok) return;
  useStore.getState().deleteBlock(block.id);
  after();
}

export function BlockPanel({
  block,
  onClose,
  onSelect,
}: {
  block: Block;
  onClose: () => void;
  /** Open another block (the new copy after a quick copy). */
  onSelect?: (blockId: string) => void;
}) {
  const inventory = useStore((s) => s.inventory);
  const products = useStore((s) => s.products);
  const [assigning, setAssigning] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );
  const records = inventory.filter((r) => r.blockId === block.id);
  const floors = sortFloors(block.floors);
  const totalUnits = records.reduce((s, r) => s + r.quantity, 0);

  return (
    <div className="flex min-h-full flex-col" data-testid="block-panel">
      {/* Block ID · units · outgoing */}
      <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur">
        <div
          className="flex h-11 min-w-11 items-center justify-center rounded-xl bg-brand-600 px-2 text-lg font-bold tracking-tight text-white shadow-xs"
          aria-label={`Block ${block.code}`}
          data-testid="block-code"
        >
          {block.code}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="num truncate text-lg font-semibold text-slate-900" data-testid="block-units">
            {totalUnits.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500">units</div>
        </div>
        <OutgoingToggle block={block} />
        <IconButton label="Close panel" onClick={onClose} className="-mr-1.5">
          <IconX size={18} />
        </IconButton>
      </div>

      {/* Assign product: the main action */}
      <div className="px-4 pt-3">
        {assigning && floors.length ? (
          <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-3">
            <AssignForm block={block} floors={floors} onDone={() => setAssigning(false)} />
          </div>
        ) : (
          <Button
            variant="primary"
            className="w-full"
            icon={<IconPlus size={16} />}
            disabled={!floors.length}
            onClick={() => setAssigning(true)}
          >
            Assign product
          </Button>
        )}
        {onSelect && !assigning && <QuickCopy block={block} onSelect={onSelect} />}
      </div>

      {/* Floors and their products */}
      <div className="flex flex-col gap-2 px-4 pb-3 pt-3">
        {floors.map((floor) => (
          <FloorRow
            key={floor.id}
            block={block}
            floor={floor}
            records={records
              .filter((r) => r.floorId === floor.id && productById.has(r.productId))
              .map((r) => ({ record: r, product: productById.get(r.productId)! }))}
          />
        ))}
        {floors.length === 0 && (
          <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-500">
            This block has no floors. Add one to store products.
          </p>
        )}
        <button
          type="button"
          onClick={() => useStore.getState().addFloor(block.id)}
          className="inline-flex items-center gap-1 self-start rounded-md px-1.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
        >
          <IconPlus size={13} />
          Add floor
        </button>
      </div>

      <Section
        title="Position & size"
        icon={<IconFit size={16} />}
        meta={`col ${block.x + 1} · row ${block.y + 1} · ${block.w}×${block.h}`}
        defaultOpen={false}
        className="border-t"
      >
        <Geometry block={block} />
      </Section>

      <Section
        title="Copy block"
        icon={<IconCopy size={16} />}
        meta={copyOpen ? undefined : "Same size and stock"}
        open={copyOpen}
        onOpenChange={setCopyOpen}
        testId="copy-block"
      >
        <CopyBlock block={block} />
      </Section>

      <div className="mt-auto px-4 py-4">
        <Button
          variant="danger"
          className="w-full sm:w-auto"
          icon={<IconTrash size={16} />}
          onClick={() => void deleteBlockWithConfirm(block, onClose)}
        >
          Delete block {block.code}
        </Button>
      </div>
    </div>
  );
}

/**
 * Arrow buttons that put an empty copy (same size and floors) right next to the block and
 * open it, so pressing the same arrow again keeps adding copies in a row.
 */
function QuickCopy({ block, onSelect }: { block: Block; onSelect: (blockId: string) => void }) {
  const toast = useUi((s) => s.toast);
  const copy = (dx: number, dy: number) => {
    const res = useStore.getState().copyBlock(block.id, dx, dy, 1, false);
    if (res.error) return toast(res.error, "error");
    onSelect(res.blocks![0].id);
  };
  const arrow = (label: string, dx: number, dy: number, icon: React.ReactNode) => (
    <IconButton label={label} onClick={() => copy(dx, dy)} className="ring-1 ring-inset ring-slate-200">
      {icon}
    </IconButton>
  );
  return (
    <div className="mt-2 flex items-center gap-1.5" data-testid="quick-copy">
      <IconCopy size={16} className="text-slate-400" />
      <span className="mr-auto text-xs font-medium text-slate-600">Copy next to it</span>
      {arrow("Copy to the left", -block.w, 0, <IconArrowLeft size={18} />)}
      {arrow("Copy above", 0, -block.h, <IconArrowLeft size={18} className="rotate-90" />)}
      {arrow("Copy below", 0, block.h, <IconArrowRight size={18} className="rotate-90" />)}
      {arrow("Copy to the right", block.w, 0, <IconArrowRight size={18} />)}
    </div>
  );
}

/** Outgoing (dispatch) block: confirmed documents take stock from it, returns are put on it. */
function OutgoingToggle({ block }: { block: Block }) {
  const on = !!block.outgoing;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Outgoing block"
      title="Outgoing block: dispatch takes stock from it, returns come back to it"
      data-testid="outgoing-toggle"
      onClick={() => useStore.getState().setBlockOutgoing(block.id, !on)}
      className={cx(
        "flex h-9 shrink-0 items-center gap-2 rounded-full border pl-2.5 pr-1.5 text-xs font-semibold transition-colors",
        on
          ? "border-amber-300 bg-amber-50 text-amber-800"
          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
      )}
    >
      <IconTruck size={16} className={on ? "text-amber-600" : "text-slate-400"} />
      Outgoing
      <span
        aria-hidden="true"
        className={cx(
          "relative h-5 w-9 shrink-0 rounded-full transition-colors",
          on ? "bg-amber-500" : "bg-slate-300",
        )}
      >
        <span
          className={cx(
            "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-[left]",
            on ? "left-[18px]" : "left-0.5",
          )}
        />
      </span>
    </button>
  );
}

function Geometry({ block }: { block: Block }) {
  const toast = useUi((s) => s.toast);
  const commit = (patch: Partial<Pick<Block, "x" | "y" | "w" | "h">>) => {
    const err = useStore.getState().updateBlock(block.id, patch);
    if (err) toast(err, "error");
  };
  const field = (
    label: string,
    value: number,
    toPatch: (n: number) => Partial<Pick<Block, "x" | "y" | "w" | "h">>,
  ) => (
    <Field label={label}>
      <NumberInput
        min={1}
        value={value}
        aria-label={`Block ${label.toLowerCase()}`}
        onCommit={(n) => commit(toPatch(n))}
        className="w-full text-center"
      />
    </Field>
  );
  return (
    <div className="grid grid-cols-4 gap-2">
      {field("Column", block.x + 1, (n) => ({ x: n - 1 }))}
      {field("Row", block.y + 1, (n) => ({ y: n - 1 }))}
      {field("Width", block.w, (n) => ({ w: n }))}
      {field("Depth", block.h, (n) => ({ h: n }))}
    </div>
  );
}

/** "Copy" section: copies of this block, each shifted by a column/row step, with the same floors and stock. */
function CopyBlock({ block }: { block: Block }) {
  const toast = useUi((s) => s.toast);
  const setPreview = useUi((s) => s.setCopyPreview);
  const warehouse = useStore((s) => s.warehouses.find((w) => w.id === block.warehouseId));
  const blocks = useStore((s) => s.blocks);
  const units = useStore((s) => s.inventory.filter((r) => r.blockId === block.id).reduce((t, r) => t + r.quantity, 0));
  const [dx, setDx] = useState(String(block.w));
  const [dy, setDy] = useState("0");
  const [count, setCount] = useState("1");

  const toInt = (v: string) => (/^-?\d+$/.test(v.trim()) ? Number(v) : NaN);
  const stepX = toInt(dx);
  const stepY = toInt(dy);
  const n = toInt(count);
  const ok = Number.isInteger(stepX) && Number.isInteger(stepY) && Number.isInteger(n) && n >= 1 && n <= MAX_COPIES && (stepX !== 0 || stepY !== 0);

  const rects = useMemo(() => {
    if (!ok || !warehouse) return [];
    const placed = blocks.filter((b) => b.warehouseId === warehouse.id);
    const out = [];
    for (let i = 1; i <= n; i++) {
      const r = { x: block.x + stepX * i, y: block.y + stepY * i, w: block.w, h: block.h };
      const valid = !validateBlockRect(warehouse, placed, r);
      out.push({ ...r, valid });
      if (valid) placed.push({ ...block, ...r, id: `preview-${i}` });
    }
    return out;
  }, [ok, warehouse, blocks, block, stepX, stepY, n]);

  useEffect(() => {
    setPreview(rects.length ? rects : null);
  }, [rects, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);

  const bad = rects.findIndex((r) => !r.valid);
  const field = (label: string, v: string, set: (v: string) => void, aria: string, allowMinus: boolean) => (
    <Field label={label}>
      <Input
        type="text"
        inputMode={allowMinus ? "text" : "numeric"}
        aria-label={aria}
        value={v}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(e.target.value.replace(allowMinus ? /[^\d-]/g : /[^\d]/g, "").replace(/(?!^)-/g, "").slice(0, 4))}
        className="num w-full text-center"
      />
    </Field>
  );

  return (
    <div>
      <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
        {field("Column +", dx, setDx, "Copy column step", true)}
        {field("Row +", dy, setDy, "Copy row step", true)}
        {field("Copies", count, setCount, "Number of copies", false)}
        <Button
          variant="primary"
          icon={<IconCopy size={16} />}
          disabled={!ok || bad !== -1}
          onClick={() => {
            const res = useStore.getState().copyBlock(block.id, stepX, stepY, n);
            if (res.error) return toast(res.error, "error");
            const codes = res.blocks!.map((b) => b.code).join(", ");
            toast(`Copied ${block.code} → ${codes}${units ? ` with ${units} units each` : ""}.`, "success");
          }}
        >
          Copy
        </Button>
      </div>
      <p className={cx("mt-2 flex items-start gap-1.5 text-xs leading-snug", bad !== -1 || !ok ? "text-red-600" : "text-slate-500")}>
        {bad !== -1 || !ok ? <IconAlert size={14} className="mt-px" /> : <IconInfo size={14} className="mt-px text-brand-500" />}
        <span>
          {!ok
            ? stepX === 0 && stepY === 0
              ? "Set a column or row step (e.g. Column + 2) so copies don't overlap the block."
              : `Enter whole numbers; copies 1–${MAX_COPIES}. Use a minus to go left/up.`
            : bad !== -1
              ? `Copy ${bad + 1} at column ${rects[bad].x + 1}, row ${rects[bad].y + 1} does not fit (overlap, wall or outside the grid).`
              : `${n === 1 ? "Copy" : `${n} copies`} at ${rects
                  .slice(0, 4)
                  .map((r) => `col ${r.x + 1} row ${r.y + 1}`)
                  .join(", ")}${n > 4 ? "…" : ""} — same size, floors and product amounts. Shown dashed on the map.`}
        </span>
      </p>
    </div>
  );
}

function FloorRow({
  block,
  floor,
  records,
}: {
  block: Block;
  floor: Floor;
  records: { record: InventoryRecord; product: Product }[];
}) {
  const store = useStore.getState;
  const [stacking, setStacking] = useState<string | null>(null);
  const toast = useUi((s) => s.toast);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(floor.name);
  const code = locationCode(block, floor);
  const units = records.reduce((t, r) => t + r.record.quantity, 0);

  return (
    <div
      className="rounded-xl border border-slate-200 bg-white"
      data-testid={`floor-row-${code}`}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <Code>{code}</Code>
        {editing ? (
          <Input
            autoFocus
            value={name}
            aria-label="Floor name"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              store().renameFloor(block.id, floor.id, name);
              setEditing(false);
            }}
            onKeyDown={(e) =>
              e.key === "Enter" && (e.target as HTMLInputElement).blur()
            }
            className="h-8 w-32"
          />
        ) : (
          <span className="min-w-0 truncate text-sm font-medium text-slate-800">{floorLabel(floor)}</span>
        )}
        <span className="num ml-auto whitespace-nowrap text-xs text-slate-400">
          {records.length ? `${units.toLocaleString()} units` : "Empty"}
        </span>
        <div className="flex items-center gap-0.5">
          <IconButton size="sm" label={`Rename ${floorLabel(floor)}`} onClick={() => setEditing(true)}>
            <IconPencil size={15} />
          </IconButton>
          <IconButton
            size="sm"
            variant="dangerGhost"
            label={`Remove ${floorLabel(floor)}`}
            onClick={async () => {
              if (
                records.length &&
                !(await askConfirm({
                  title: `Remove ${floorLabel(floor)}?`,
                  message: `Its ${records.length} product assignment(s) at ${code} will be removed.`,
                  confirmLabel: "Remove floor",
                }))
              )
                return;
              store().removeFloor(block.id, floor.id);
            }}
          >
            <IconTrash size={15} />
          </IconButton>
        </div>
      </div>
      {records.length > 0 && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {records.map(({ record, product }) => (
            <li key={record.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
              <div className="min-w-[8rem] flex-1">
                <div className="truncate text-sm font-medium text-slate-900" title={product.name}>
                  {product.name}
                </div>
                <div className="num truncate font-mono text-[11px] text-slate-500">
                  {product.sku}
                  <span className="font-sans">{product.category && ` · ${product.category}`}</span>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <PackQtyInput
                  value={record.quantity}
                  packSize={packSizeOf(product)}
                  label={`Quantity of ${product.sku} at ${code}`}
                  onCommit={(q) => {
                    const err = store().setStockQuantity(record.id, q);
                    if (err) toast(err, "error");
                  }}
                />
                <IconButton
                  size="sm"
                  variant="ghost"
                  className={stacking === record.id ? "!bg-brand-50 !text-brand-700" : "text-slate-400"}
                  label={`Count ${product.sku} at ${code} by stack`}
                  onClick={() => setStacking(stacking === record.id ? null : record.id)}
                >
                  <IconLayers size={15} />
                </IconButton>
                <IconButton
                  size="sm"
                  variant="ghost"
                  className="text-slate-400 hover:!bg-red-50 hover:!text-red-600"
                  label={`Remove ${product.sku} from ${code}`}
                  onClick={() => store().removeStock(record.id)}
                >
                  <IconX size={15} />
                </IconButton>
              </div>
              {stacking === record.id && (
                <StackRecount
                  packSize={packSizeOf(product)}
                  onSet={(q) => {
                    const err = store().setStockQuantity(record.id, q);
                    if (err) return toast(err, "error");
                    toast(`${product.name} at ${code}: ${q.toLocaleString()} units.`, "success");
                    setStacking(null);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function QtyInput({
  value,
  onCommit,
  label,
}: {
  value: number;
  onCommit: (q: number) => void;
  label: string;
}) {
  const [v, setV] = useState(String(value));
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setV(String(value));
  }
  const commit = () => {
    const n = Number(v);
    if (v.trim() && String(n) === String(value)) return setV(String(n));
    if (!v.trim() || !Number.isInteger(n) || n < 0) {
      setV(String(value));
      return;
    }
    onCommit(n);
  };
  return (
    <Input
      type="text"
      inputMode="numeric"
      aria-label={label}
      value={v}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value.replace(/[^\d]/g, ""))}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      className="num h-8 w-20 text-right"
    />
  );
}

const digitsOnly = (v: string) => v.replace(/[^\d]/g, "");

/**
 * Stock quantity entry. For a product sold in packs it shows "packs × size + loose units" and
 * commits the total in units (56 packs × 12 + 6 = 678); otherwise a plain quantity field.
 */
export function PackQtyInput({
  value,
  packSize,
  onCommit,
  label,
}: {
  value: number;
  packSize: number;
  onCommit: (q: number) => void;
  label: string;
}) {
  const split = splitPacks(value, packSize);
  const [packs, setPacks] = useState(String(split.packs));
  const [loose, setLoose] = useState(String(split.loose));
  const [prev, setPrev] = useState(`${value}/${packSize}`);
  if (prev !== `${value}/${packSize}`) {
    setPrev(`${value}/${packSize}`);
    setPacks(String(split.packs));
    setLoose(String(split.loose));
  }
  if (packSize <= 1)
    return <QtyInput value={value} onCommit={onCommit} label={label} />;
  const total = packTotal(Number(packs || 0), Number(loose || 0), packSize);
  const commit = () => {
    if (total === value) {
      setPacks(String(split.packs));
      setLoose(String(split.loose));
      return;
    }
    onCommit(total);
  };
  const box = (
    v: string,
    set: (v: string) => void,
    aria: string,
    suffix: string,
  ) => (
    <label className="flex items-center gap-1">
      <Input
        type="text"
        inputMode="numeric"
        aria-label={aria}
        value={v}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(digitsOnly(e.target.value))}
        onBlur={commit}
        onKeyDown={(e) =>
          e.key === "Enter" && (e.target as HTMLInputElement).blur()
        }
        className="num h-8 w-14 text-right"
      />
      <span className="whitespace-nowrap text-[11px] text-slate-500">{suffix}</span>
    </label>
  );
  return (
    <div
      className="flex flex-wrap items-center gap-x-1.5 gap-y-1"
      data-testid="pack-qty"
    >
      {box(
        packs,
        setPacks,
        `Packs of ${label.replace(/^Quantity of /, "")}`,
        `pk ×${packSize}`,
      )}
      <span className="text-slate-400">+</span>
      {box(
        loose,
        setLoose,
        `Loose units of ${label.replace(/^Quantity of /, "")}`,
        "pcs",
      )}
      <span
        className="num whitespace-nowrap rounded-md bg-slate-50 px-1.5 py-0.5 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-200"
        aria-label={label}
      >
        = {total.toLocaleString()}
      </span>
    </div>
  );
}

/**
 * Stack calculator: how many in one layer of the stack × how many layers. 7 in a layer and
 * 9 layers = 63 (packs for a product sold in packs, otherwise units). Reports the result.
 */
function StackFields({
  unit,
  onTotal,
  autoFocus,
  live,
}: {
  unit: "packs" | "units";
  onTotal: (n: number) => void;
  autoFocus?: boolean;
  /** Report every change (0 while a field is empty), not only complete results. */
  live?: boolean;
}) {
  const [inLayer, setInLayer] = useState("");
  const [layers, setLayers] = useState("");
  const a = Number(inLayer || 0);
  const b = Number(layers || 0);
  const total = a * b;
  const change = (va: string, vb: string) => {
    const n = Number(va || 0) * Number(vb || 0);
    if (va && vb) onTotal(n);
    else if (live) onTotal(0);
  };
  const box = (label: string, v: string, aria: string, set: (v: string) => void, focus?: boolean) => (
    <Field label={label}>
      <Input
        type="text"
        inputMode="numeric"
        enterKeyHint="next"
        value={v}
        autoFocus={focus}
        placeholder="0"
        aria-label={aria}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(digitsOnly(e.target.value).slice(0, 5))}
        className="num w-20 text-center"
      />
    </Field>
  );
  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="stack-fields">
      {box("In stack", inLayer, `${unit === "packs" ? "Packs" : "Units"} in one layer of the stack`, (v) => {
        setInLayer(v);
        change(v, layers);
      }, autoFocus)}
      <span className="pb-2 text-slate-400">×</span>
      {box("Layers", layers, "Layers of the stack", (v) => {
        setLayers(v);
        change(inLayer, v);
      })}
      <div className="pb-2 text-sm text-slate-600" data-testid="stack-total">
        ={" "}
        <strong className="num text-slate-900">{total.toLocaleString()}</strong> {unit}
      </div>
    </div>
  );
}

/** Recount the stock of one product on a floor by its stack: sets the quantity. */
function StackRecount({ packSize, onSet }: { packSize: number; onSet: (quantity: number) => void }) {
  const [n, setN] = useState(0);
  const unit = packSize > 1 ? "packs" : "units";
  return (
    <div className="flex w-full flex-wrap items-end gap-2 rounded-lg bg-brand-50/60 p-2.5">
      <StackFields unit={unit} onTotal={setN} autoFocus live />
      <Button size="sm" variant="primary" className="mb-1 ml-auto" disabled={!n} onClick={() => onSet(n * packSize)}>
        Set {n.toLocaleString()} {unit}
      </Button>
    </div>
  );
}

/** Packs / loose / quantity fields for adding stock; reports the total in units. */
function AddQtyFields({
  packSize,
  packs,
  loose,
  setPacks,
  setLoose,
  autoFocus,
}: {
  packSize: number;
  packs: string;
  loose: string;
  setPacks: (v: string) => void;
  setLoose: (v: string) => void;
  autoFocus?: boolean;
}) {
  const field = (
    label: string,
    v: string,
    set: (v: string) => void,
    aria: string,
    focus?: boolean,
  ) => (
    <Field label={label}>
      <Input
        type="text"
        inputMode="numeric"
        enterKeyHint="done"
        value={v}
        autoFocus={focus}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(digitsOnly(e.target.value))}
        className="num w-24"
        aria-label={aria}
      />
    </Field>
  );
  if (packSize <= 1)
    return field("Quantity", loose, setLoose, "Quantity to assign", autoFocus);
  return (
    <>
      {field(`Packs (×${packSize})`, packs, setPacks, "Packs to assign", autoFocus)}
      {field("Loose units", loose, setLoose, "Loose units to assign")}
      <div className="pb-2 text-sm text-slate-600">
        ={" "}
        <strong className="num text-slate-900">
          {packTotal(
            Number(packs || 0),
            Number(loose || 0),
            packSize,
          ).toLocaleString()}
        </strong>{" "}
        units
      </div>
    </>
  );
}

/**
 * Assign a product to a floor of the block. A product whose units per pack were never set is
 * asked for it once; the number typed is saved to the product.
 */
function AssignForm({
  block,
  floors,
  onDone,
}: {
  block: Block;
  floors: Floor[];
  onDone: () => void;
}) {
  const store = useStore.getState;
  const products = useStore((s) => s.products);
  const toast = useUi((s) => s.toast);
  const [floorId, setFloorId] = useState(floors[0].id);
  const [mode, setMode] = useState<"existing" | "new">(
    products.length ? "existing" : "new",
  );
  const [picked, setPicked] = useState<Product | null>(null);
  const [packs, setPacks] = useState("");
  const [loose, setLoose] = useState("");
  const [packText, setPackText] = useState("");
  const [draft, setDraft] = useState({
    sku: "",
    name: "",
    category: "",
    barcode: "",
    packSize: "1",
  });
  const floor = floors.find((f) => f.id === floorId) ?? floors[0];
  const code = locationCode(block, floor);
  const product = picked ? products.find((p) => p.id === picked.id) : undefined;
  const askPack = mode === "existing" && !!product && product.packSize === undefined;

  const draftPack = Number(draft.packSize || 1);
  const packSize =
    mode === "existing" ? packSizeOf(product) : draftPack > 1 ? draftPack : 1;

  const savePack = () => {
    if (!product) return;
    const n = Number(packText.trim() || "1");
    if (!Number.isInteger(n) || n < 1 || n > MAX_PACK_SIZE)
      return toast(`Units per pack must be a whole number from 1 to ${MAX_PACK_SIZE}.`, "error");
    const res = store().saveProduct({ ...product, packSize: n });
    if (res.error) toast(res.error, "error");
  };

  const submit = () => {
    if (askPack) return savePack();
    const quantity = packTotal(
      Number(packs || 0),
      Number(loose || 0),
      packSize,
    );
    if (!Number.isInteger(quantity) || quantity < 0)
      return toast("Quantity must be a whole number ≥ 0.", "error");
    let target: Product | undefined;
    if (mode === "existing") {
      target = product;
      if (!target)
        return toast(
          "Search and tap a product first (type part of its name or SKU).",
          "error",
        );
    } else {
      const res = store().saveProduct({ ...draft, packSize: draftPack || 1 });
      if (res.error) return toast(res.error, "error");
      target = res.product;
    }
    const err = store().assignStock(target!.id, block.id, floor.id, quantity);
    if (err) return toast(err, "error");
    toast(`${target!.name} assigned to ${code}.`, "success");
    onDone();
  };

  return (
    <form
      className="flex flex-col gap-3"
      data-testid="assign-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          size="sm"
          value={mode}
          onChange={setMode}
          ariaLabel="Product source"
          options={[
            { id: "existing", label: "Existing product" },
            { id: "new", label: "New product" },
          ]}
        />
        <button
          type="button"
          onClick={onDone}
          className="ml-auto rounded px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-white"
        >
          Cancel
        </button>
      </div>

      {floors.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Floor">
          <span className="mr-0.5 text-xs font-medium text-slate-600">Floor</span>
          {floors.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={f.id === floor.id}
              onClick={() => setFloorId(f.id)}
              className={cx(
                "h-8 min-w-10 rounded-lg px-2.5 text-sm font-semibold ring-1 ring-inset transition-colors",
                f.id === floor.id
                  ? "bg-brand-600 text-white ring-brand-600"
                  : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50",
              )}
            >
              F{f.level}
            </button>
          ))}
        </div>
      )}

      {mode === "existing" ? (
        <div className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Product
          <ProductPicker products={products} value={product ?? null} onChange={setPicked} autoFocus />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="SKU">
            <Input
              value={draft.sku}
              onChange={(e) => setDraft({ ...draft, sku: e.target.value })}
              autoFocus
              aria-label="New SKU"
            />
          </Field>
          <Field label="Barcode (optional)">
            <Input
              value={draft.barcode}
              onChange={(e) => setDraft({ ...draft, barcode: e.target.value })}
            />
          </Field>
          <Field label="Product name">
            <Input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              aria-label="New product name"
            />
          </Field>
          <Field label="Category">
            <Input
              value={draft.category}
              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
            />
          </Field>
          <Field label="Units per pack (1 = no packs)">
            <Input
              type="text"
              inputMode="numeric"
              value={draft.packSize}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  packSize: digitsOnly(e.target.value).slice(
                    0,
                    String(MAX_PACK_SIZE).length,
                  ),
                })
              }
              aria-label="New product units per pack"
            />
          </Field>
        </div>
      )}

      {askPack ? (
        <div data-testid="ask-pack">
          <label className="text-xs font-medium text-slate-600" htmlFor="ask-pack-input">
            Units per pack
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <Input
              id="ask-pack-input"
              type="text"
              inputMode="numeric"
              enterKeyHint="next"
              autoFocus
              placeholder="e.g. 12"
              value={packText}
              aria-label="Units per pack"
              onChange={(e) => setPackText(digitsOnly(e.target.value).slice(0, String(MAX_PACK_SIZE).length))}
              className="num w-28"
            />
            <Button type="submit" variant="primary">
              Next
            </Button>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-slate-500">
            Asked once and saved to the product. 1 = single units.
          </p>
        </div>
      ) : (
        (mode === "new" || product) && (
          <div className="flex flex-col gap-3">
          <StackFields
            unit={packSize > 1 ? "packs" : "units"}
            onTotal={(n) => (packSize > 1 ? setPacks(String(n)) : setLoose(String(n)))}
          />
          <div className="flex flex-wrap items-end gap-2.5">
            <AddQtyFields
              packSize={packSize}
              packs={packs}
              loose={loose}
              setPacks={setPacks}
              setLoose={setLoose}
              autoFocus={mode === "existing"}
            />
            <Button type="submit" variant="primary" className="ml-auto" icon={<IconCheck size={16} />}>
              Assign to {code}
            </Button>
          </div>
          </div>
        )
      )}
    </form>
  );
}
