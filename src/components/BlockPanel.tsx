import { useEffect, useMemo, useState, type ReactNode } from "react";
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
  SearchInput,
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
}: {
  block: Block;
  onClose: () => void;
}) {
  const store = useStore.getState;
  const toast = useUi((s) => s.toast);
  const inventory = useStore((s) => s.inventory);
  const products = useStore((s) => s.products);
  const [code, setCode] = useState(block.code);
  const [search, setSearch] = useState("");
  const [assignFloor, setAssignFloor] = useState<string | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );
  const records = inventory.filter((r) => r.blockId === block.id);
  const q = search.trim().toLowerCase();
  const matches = (p: Product | undefined) =>
    !q ||
    (p &&
      [p.sku, p.name, p.category, p.barcode].some((v) =>
        v.toLowerCase().includes(q),
      ));
  const floors = sortFloors(block.floors);
  const totalUnits = records.reduce((s, r) => s + r.quantity, 0);
  const skuCount = new Set(records.map((r) => r.productId)).size;

  const saveCode = () => {
    if (code === block.code) return;
    const err = store().updateBlock(block.id, { code });
    if (err) {
      toast(err, "error");
      setCode(block.code);
    } else setCode(code.trim().toUpperCase());
  };

  return (
    <div className="flex min-h-full flex-col" data-testid="block-panel">
      {/* Block info */}
      <div className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/95 px-4 pb-3 pt-4 backdrop-blur">
        <div className="flex items-start gap-3">
          <div className="flex h-11 min-w-11 items-center justify-center rounded-xl bg-brand-600 px-2 text-lg font-bold tracking-tight text-white shadow-xs">
            {block.code}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Storage block</div>
            <div className="mt-0.5 flex items-center gap-2">
              <Input
                aria-label="Block ID"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                onBlur={saveCode}
                onKeyDown={(e) =>
                  e.key === "Enter" && (e.target as HTMLInputElement).blur()
                }
                className="h-8 w-28 font-mono text-sm font-semibold"
                title="Block ID — used in location codes such as A-F1"
              />
            </div>
          </div>
          <IconButton label="Close panel" onClick={onClose} className="-mr-1.5 -mt-1">
            <IconX size={18} />
          </IconButton>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <MiniStat label="Floors" value={floors.length} />
          <MiniStat label="SKUs" value={skuCount} />
          <MiniStat label="Units" value={totalUnits.toLocaleString()} />
        </div>
        <OutgoingToggle block={block} />
      </div>

      <Section title="Position & size" icon={<IconFit size={16} />} meta={`col ${block.x + 1} · row ${block.y + 1} · ${block.w}×${block.h}`}>
        <Geometry block={block} />
      </Section>

      <Section
        title="Floors & stock"
        icon={<IconLayers size={16} />}
        meta={`${floors.length} floor${floors.length === 1 ? "" : "s"} · ${records.length} assignment${records.length === 1 ? "" : "s"}`}
      >
        <div className="mb-3 flex items-center gap-2">
          <SearchInput
            placeholder="Search products in this block…"
            aria-label="Search products in this block"
            value={search}
            onValueChange={setSearch}
            className="flex-1"
          />
          <Button
            variant="secondary"
            onClick={() => store().addFloor(block.id)}
            icon={<IconPlus size={16} />}
          >
            Add floor
          </Button>
        </div>
        <div className="flex flex-col gap-2">
          {floors.map((floor) => {
            const floorRecords = records.filter(
              (r) =>
                r.floorId === floor.id && matches(productById.get(r.productId)),
            );
            if (q && floorRecords.length === 0) return null;
            return (
              <FloorRow
                key={floor.id}
                block={block}
                floor={floor}
                records={floorRecords.map((r) => ({
                  record: r,
                  product: productById.get(r.productId)!,
                }))}
                assigning={assignFloor === floor.id}
                onAssign={() =>
                  setAssignFloor(assignFloor === floor.id ? null : floor.id)
                }
              />
            );
          })}
        </div>
        {q && !records.some((r) => matches(productById.get(r.productId))) && (
          <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-500">
            No products in block {block.code} match “{search}”.
          </p>
        )}
        {floors.length === 0 && (
          <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-500">
            This block has no floors. Add one to store products.
          </p>
        )}
      </Section>

      <Section
        title="Copy block"
        icon={<IconCopy size={16} />}
        meta={copyOpen ? undefined : "Duplicate with the same stock"}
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

/** Outgoing (dispatch) block: confirmed documents take stock from it, returns are put on it. */
function OutgoingToggle({ block }: { block: Block }) {
  const on = !!block.outgoing;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-testid="outgoing-toggle"
      onClick={() => useStore.getState().setBlockOutgoing(block.id, !on)}
      className={cx(
        "mt-2 flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors",
        on
          ? "border-amber-300 bg-amber-50 text-amber-900"
          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
      )}
    >
      <IconTruck size={18} className={on ? "text-amber-600" : "text-slate-400"} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">Outgoing block</span>
        <span className="block text-xs leading-snug opacity-75">
          {on
            ? "Dispatch takes stock from here; returns come back here."
            : "Mark it to dispatch from it and take returns into it."}
        </span>
      </span>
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

function MiniStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 ring-1 ring-inset ring-slate-200/70">
      <div className="num text-sm font-semibold text-slate-900">{value}</div>
      <div className="text-[11px] text-slate-500">{label}</div>
    </div>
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
  assigning,
  onAssign,
}: {
  block: Block;
  floor: Floor;
  records: { record: InventoryRecord; product: Product }[];
  assigning: boolean;
  onAssign: () => void;
}) {
  const store = useStore.getState;
  const toast = useUi((s) => s.toast);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(floor.name);
  const code = locationCode(block, floor);
  const units = records.reduce((t, r) => t + r.record.quantity, 0);

  return (
    <div
      className={cx("rounded-xl border bg-white transition-colors", assigning ? "border-brand-300 ring-2 ring-brand-500/10" : "border-slate-200")}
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
        <span className="num ml-auto hidden whitespace-nowrap text-xs text-slate-400 sm:inline">
          {records.length ? `${units.toLocaleString()} units` : "Empty"}
        </span>
        <div className="ml-auto flex items-center gap-0.5 sm:ml-1">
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
          <Button
            size="sm"
            variant={assigning ? "ghost" : records.length ? "secondary" : "subtle"}
            onClick={onAssign}
            icon={assigning ? undefined : <IconPlus size={14} />}
            className="ml-1"
          >
            {assigning ? "Cancel" : "Assign product"}
          </Button>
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
                  className="text-slate-400 hover:!bg-red-50 hover:!text-red-600"
                  label={`Remove ${product.sku} from ${code}`}
                  onClick={() => store().removeStock(record.id)}
                >
                  <IconX size={15} />
                </IconButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      {assigning && (
        <div className="rounded-b-xl border-t border-brand-100 bg-brand-50/50 px-3 py-3">
          <AssignForm block={block} floor={floor} onDone={onAssign} />
        </div>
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

/** Packs / loose / quantity fields for adding stock; reports the total in units. */
function AddQtyFields({
  packSize,
  packs,
  loose,
  setPacks,
  setLoose,
}: {
  packSize: number;
  packs: string;
  loose: string;
  setPacks: (v: string) => void;
  setLoose: (v: string) => void;
}) {
  const field = (
    label: string,
    v: string,
    set: (v: string) => void,
    aria: string,
  ) => (
    <Field label={label}>
      <Input
        type="text"
        inputMode="numeric"
        value={v}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(digitsOnly(e.target.value))}
        className="num w-24"
        aria-label={aria}
      />
    </Field>
  );
  if (packSize <= 1)
    return field("Quantity", loose, setLoose, "Quantity to assign");
  return (
    <>
      {field(`Packs (×${packSize})`, packs, setPacks, "Packs to assign")}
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

function AssignForm({
  block,
  floor,
  onDone,
}: {
  block: Block;
  floor: Floor;
  onDone: () => void;
}) {
  const store = useStore.getState;
  const products = useStore((s) => s.products);
  const toast = useUi((s) => s.toast);
  const [mode, setMode] = useState<"existing" | "new">(
    products.length ? "existing" : "new",
  );
  const [picked, setPicked] = useState<Product | null>(null);
  const [packs, setPacks] = useState("0");
  const [loose, setLoose] = useState("1");
  const [draft, setDraft] = useState({
    sku: "",
    name: "",
    category: "",
    barcode: "",
    packSize: "1",
  });
  const resolve = () => (picked ? products.find((p) => p.id === picked.id) : undefined);

  const draftPack = Number(draft.packSize || 1);
  const packSize =
    mode === "existing" ? packSizeOf(resolve()) : draftPack > 1 ? draftPack : 1;

  const submit = () => {
    const quantity = packTotal(
      Number(packs || 0),
      Number(loose || 0),
      packSize,
    );
    if (!Number.isInteger(quantity) || quantity < 0)
      return toast("Quantity must be a whole number ≥ 0.", "error");
    let product: Product | undefined;
    if (mode === "existing") {
      product = resolve();
      if (!product)
        return toast(
          "Search and tap a product first (type part of its name or SKU).",
          "error",
        );
    } else {
      const res = store().saveProduct({ ...draft, packSize: draftPack || 1 });
      if (res.error) return toast(res.error, "error");
      product = res.product;
    }
    const err = store().assignStock(product!.id, block.id, floor.id, quantity);
    if (err) return toast(err, "error");
    toast(
      `${product!.name} assigned to ${locationCode(block, floor)}.`,
      "success",
    );
    onDone();
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Segmented
        size="sm"
        value={mode}
        onChange={setMode}
        ariaLabel="Product source"
        className="self-start"
        options={[
          { id: "existing", label: "Existing product" },
          { id: "new", label: "New product" },
        ]}
      />
      {mode === "existing" ? (
        <div className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Product
          <ProductPicker products={products} value={resolve() ?? null} onChange={setPicked} autoFocus />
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
      <div className="flex flex-wrap items-end gap-2.5">
        <AddQtyFields
          packSize={packSize}
          packs={packs}
          loose={loose}
          setPacks={setPacks}
          setLoose={setLoose}
        />
        <Button type="submit" variant="primary" className="ml-auto" icon={<IconCheck size={16} />}>
          Assign to {locationCode(block, floor)}
        </Button>
      </div>
    </form>
  );
}
