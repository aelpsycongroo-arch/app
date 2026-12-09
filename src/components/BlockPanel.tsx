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
import { Badge, Button, Field, Input, NumberInput, cx } from "./ui";

export function deleteBlockWithConfirm(block: Block, after: () => void) {
  const stock = useStore
    .getState()
    .inventory.filter((r) => r.blockId === block.id).length;
  const msg = stock
    ? `Delete block ${block.code}? Its ${stock} product assignment(s) will also be removed.`
    : `Delete block ${block.code}?`;
  if (!confirm(msg)) return;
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

  const saveCode = () => {
    if (code === block.code) return;
    const err = store().updateBlock(block.id, { code });
    if (err) {
      toast(err, "error");
      setCode(block.code);
    } else setCode(code.trim().toUpperCase());
  };

  return (
    <div className="flex flex-col" data-testid="block-panel">
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
        <h2 className="text-lg font-semibold">Block</h2>
        <Input
          aria-label="Block ID"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onBlur={saveCode}
          onKeyDown={(e) =>
            e.key === "Enter" && (e.target as HTMLInputElement).blur()
          }
          className="w-24 text-lg font-bold"
        />
        <span className="text-sm text-slate-500">
          {floors.length} floors · {records.length} SKUs · {totalUnits} units
        </span>
        <Button
          variant="ghost"
          className="ml-auto"
          onClick={onClose}
          aria-label="Close panel"
        >
          ✕
        </Button>
      </div>

      <Geometry block={block} />
      <CopyBlock block={block} />

      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2">
        <Input
          type="search"
          placeholder="Search products in this block…"
          aria-label="Search products in this block"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1"
        />
        <Button variant="secondary" onClick={() => store().addFloor(block.id)}>
          + Add floor
        </Button>
      </div>

      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-2 font-semibold">Floor</th>
            <th className="px-2 py-2 font-semibold">Products</th>
            <th className="px-2 py-2 text-right font-semibold">Actions</th>
          </tr>
        </thead>
        <tbody>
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
        </tbody>
      </table>
      {q && !records.some((r) => matches(productById.get(r.productId))) && (
        <p className="px-4 py-3 text-sm text-slate-500">
          No products in block {block.code} match “{search}”.
        </p>
      )}
      {floors.length === 0 && (
        <p className="px-4 py-3 text-sm text-slate-500">
          This block has no floors. Add one to store products.
        </p>
      )}

      <div className="mt-auto border-t border-slate-200 p-4">
        <Button
          variant="danger"
          onClick={() => deleteBlockWithConfirm(block, onClose)}
        >
          Delete block {block.code}
        </Button>
      </div>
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
        className="w-16"
      />
    </Field>
  );
  return (
    <div className="flex gap-3 border-b border-slate-200 px-4 py-2">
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
        className="w-16"
      />
    </Field>
  );

  return (
    <div className="border-b border-slate-200 px-4 py-2" data-testid="copy-block">
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Copy block</div>
      <div className="flex flex-wrap items-end gap-3">
        {field("Column +", dx, setDx, "Copy column step", true)}
        {field("Row +", dy, setDy, "Copy row step", true)}
        {field("Copies", count, setCount, "Number of copies", false)}
        <Button
          variant="primary"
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
      <p className={cx("mt-1 text-xs", bad !== -1 || !ok ? "text-red-600" : "text-slate-500")}>
        {!ok
          ? stepX === 0 && stepY === 0
            ? "Set a column or row step (e.g. Column + 2) so copies don't overlap the block."
            : `Enter whole numbers; copies 1–${MAX_COPIES}. Use a minus to go left/up.`
          : bad !== -1
            ? `Copy ${bad + 1} at column ${rects[bad].x + 1}, row ${rects[bad].y + 1} does not fit (overlap, wall or outside the grid).`
            : `${n === 1 ? "Copy" : `${n} copies`} at ${rects
                .slice(0, 4)
                .map((r) => `col ${r.x + 1} row ${r.y + 1}`)
                .join(", ")}${n > 4 ? "…" : ""} — same size, floors and product amounts.`}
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

  return (
    <>
      <tr
        className="border-t border-slate-100 align-top"
        data-testid={`floor-row-${code}`}
      >
        <td className="px-4 py-2">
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
              className="w-28"
            />
          ) : (
            <div className="whitespace-nowrap font-medium">
              {floorLabel(floor)}
            </div>
          )}
          <Badge tone="indigo" className="mt-1 font-mono">
            {code}
          </Badge>
        </td>
        <td className="px-2 py-2">
          {records.length === 0 ? (
            <span className="text-slate-400">Empty</span>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {records.map(({ record, product }) => (
                <li
                  key={record.id}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  <div className="min-w-[7rem] flex-1">
                    <div className="truncate font-medium" title={product.name}>
                      {product.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {product.sku}
                      {product.category && ` · ${product.category}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <PackQtyInput
                      value={record.quantity}
                      packSize={packSizeOf(product)}
                      label={`Quantity of ${product.sku} at ${code}`}
                      onCommit={(q) => {
                        const err = store().setStockQuantity(record.id, q);
                        if (err) toast(err, "error");
                      }}
                    />
                    <button
                      type="button"
                      className="rounded px-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Remove ${product.sku} from ${code}`}
                      onClick={() => store().removeStock(record.id)}
                    >
                      ✕
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </td>
        <td className="px-2 py-2">
          <div className="flex flex-col items-end gap-1">
            <Button
              size="sm"
              variant={records.length ? "secondary" : "primary"}
              onClick={onAssign}
            >
              {assigning ? "Cancel" : "Assign product"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              Rename
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-red-600"
              onClick={() => {
                if (
                  records.length &&
                  !confirm(
                    `Remove ${floorLabel(floor)}? Its ${records.length} product assignment(s) will be removed.`,
                  )
                )
                  return;
                store().removeFloor(block.id, floor.id);
              }}
            >
              Remove
            </Button>
          </div>
        </td>
      </tr>
      {assigning && (
        <tr className="bg-indigo-50/60">
          <td colSpan={3} className="px-4 py-3">
            <AssignForm block={block} floor={floor} onDone={onAssign} />
          </td>
        </tr>
      )}
    </>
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
      className="w-20 text-right"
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
        className="w-14 text-right"
      />
      <span className="text-xs text-slate-500">{suffix}</span>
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
        className="whitespace-nowrap text-sm font-semibold tabular-nums"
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
        className="w-20"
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
      <div className="pb-1.5 text-sm">
        ={" "}
        <strong className="tabular-nums">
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
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex gap-3 text-xs font-medium">
        <label className="flex items-center gap-1">
          <input
            type="radio"
            checked={mode === "existing"}
            onChange={() => setMode("existing")}
          />{" "}
          Existing product
        </label>
        <label className="flex items-center gap-1">
          <input
            type="radio"
            checked={mode === "new"}
            onChange={() => setMode("new")}
          />{" "}
          New product
        </label>
      </div>
      {mode === "existing" ? (
        <div className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Product
          <ProductPicker products={products} value={resolve() ?? null} onChange={setPicked} autoFocus />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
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
      <div className="flex flex-wrap items-end gap-2">
        <AddQtyFields
          packSize={packSize}
          packs={packs}
          loose={loose}
          setPacks={setPacks}
          setLoose={setLoose}
        />
        <Button type="submit" variant="primary">
          Assign to {locationCode(block, floor)}
        </Button>
      </div>
    </form>
  );
}
