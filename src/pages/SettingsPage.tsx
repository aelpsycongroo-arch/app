import { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { askConfirm } from '../components/confirm';
import { IconDatabase, IconDownload, IconMap, IconRestore, IconSliders, IconSparkle, IconTrash, IconWalk } from '../components/icons';
import { Button, Card, Checkbox, Field, Input, NumberInput, PageHeader } from '../components/ui';
import { MAX_FLOORS, defaultFloorsOf } from '../domain/sample';
import type { Snapshot } from '../db/db';
import { saveTextFile } from '../platform';
import { useActiveWarehouse, useStore } from '../store/useStore';
import { useUi } from '../store/ui';

export function SettingsPage() {
  const settings = useStore((s) => s.settings);
  const counts = useStore(
    useShallow((s) => ({ w: s.warehouses.length, b: s.blocks.length, p: s.products.length, i: s.inventory.length, l: s.pickLists.length })),
  );
  const store = useStore.getState;
  const toast = useUi((s) => s.toast);
  const fileRef = useRef<HTMLInputElement>(null);
  const showLegend = useUi((s) => s.showLegend);
  const setShowLegend = useUi((s) => s.setShowLegend);
  const colorBlocks = useUi((s) => s.colorBlocks);
  const setColorBlocks = useUi((s) => s.setColorBlocks);

  const exportJson = async () => {
    try {
      const { savedTo } = await saveTextFile(
        `warehouse-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify({ format: 'warehouse-blueprint', version: 1, ...store().exportSnapshot() }, null, 2),
        'application/json',
      );
      if (savedTo) toast(`Backup saved to ${savedTo}`, 'success');
    } catch (e) {
      toast(`Export failed: ${e instanceof Error ? e.message : e}`, 'error');
    }
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as Partial<Snapshot> & { format?: string };
      if (data.format !== 'warehouse-blueprint' || !Array.isArray(data.warehouses)) throw new Error('Not a Warehouse Blueprint backup file.');
      const ok = await askConfirm({
        title: 'Replace all data with this backup?',
        message: `Everything currently on this device is replaced by “${file.name}”: ${data.warehouses.length} layout(s), ${(data.products ?? []).length} product(s). Export a backup first if you may need the current data.`,
        confirmLabel: 'Replace data',
      });
      if (!ok) return;
      await store().importSnapshot({
        warehouses: data.warehouses ?? [],
        blocks: data.blocks ?? [],
        products: data.products ?? [],
        inventory: data.inventory ?? [],
        pickLists: data.pickLists ?? [],
        sessions: data.sessions ?? [],
        movements: data.movements ?? [],
        settings: data.settings,
      });
      toast('Backup restored.', 'success');
    } catch (e) {
      toast(`Import failed: ${e instanceof Error ? e.message : e}`, 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-5 sm:px-6 sm:py-6">
      <PageHeader title="Settings" description="Warehouse configuration, map and routing preferences, and your data." className="!mb-1" />

      <WarehouseConfig />

      <Card title="Map preferences" icon={<IconMap size={17} />} description="Stored on this device only.">
        <Checkbox
          checked={showLegend}
          onChange={setShowLegend}
          label="Show the colour legend under the map"
          description="Explains block, aisle, wall and entrance/exit colours on the Warehouse Map."
        />
        <Checkbox
          checked={colorBlocks}
          onChange={setColorBlocks}
          label="Colour blocks by product"
          description="Each stocked block gets a colour; blocks that hold the same product get the same colour, so a product is easy to find on the map."
          className="mt-4"
        />
      </Card>

      <Card title="Walking distance & routing" icon={<IconWalk size={17} />} description="How routes are planned and how far they are.">
        <div className="flex flex-col gap-5">
          <Field
            label="Size of one grid cell (meters)"
            hint="Used to show walking distances. With 1.5 m, a route of 20 cells is 30 m."
          >
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={0.1}
                step={0.1}
                value={settings.cellSizeMeters}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v > 0) store().updateSettings({ cellSizeMeters: v });
                }}
                className="num w-28"
                aria-label="Cell size in meters"
              />
              <span className="text-sm text-slate-500">m per cell</span>
            </div>
          </Field>
          <Checkbox
            checked={settings.aisleOnly}
            onChange={(v) => store().updateSettings({ aisleOnly: v })}
            label="Walk on aisles only"
            description="When enabled, routes use only painted aisle cells (plus entrances/exits). When disabled, any open floor that is not a block or wall is walkable."
          />
        </div>
      </Card>

      <Card title="Backup & restore" icon={<IconDatabase size={17} />} description="All data is stored locally on this device.">
        <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {(
            [
              ['Layouts', counts.w],
              ['Blocks', counts.b],
              ['Products', counts.p],
              ['Stock records', counts.i],
              ['Picking lists', counts.l],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-inset ring-slate-200/70">
              <div className="num text-base font-semibold text-slate-900">{n}</div>
              <div className="truncate text-[11px] text-slate-500">{label}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<IconDownload size={16} />} onClick={() => void exportJson()}>
            Export backup (.json)
          </Button>
          <Button icon={<IconRestore size={16} />} onClick={() => fileRef.current?.click()}>
            Restore backup…
          </Button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => void importJson(e.target.files?.[0])} />
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Export a backup to move data to another device, or before reinstalling the app. Restoring replaces everything on this device.
        </p>
      </Card>

      <Card title="Sample data & reset" icon={<IconSparkle size={17} />}>
        <div className="flex flex-col divide-y divide-slate-100">
          <div className="flex flex-col items-start gap-3 pb-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-slate-900">Add sample warehouse</div>
              <div className="text-[13px] text-slate-500">A 24×16 demo layout with blocks, aisles and 15 products. Your data is kept.</div>
            </div>
            <Button
              onClick={() => {
                store().loadSample();
                toast('Sample warehouse added and selected.', 'success');
              }}
            >
              Add sample warehouse
            </Button>
          </div>
          <div className="flex flex-col items-start gap-3 pt-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-red-700">Clear all data</div>
              <div className="text-[13px] text-slate-500">Deletes every layout, product, stock record, picking list and session on this device.</div>
            </div>
            <Button
              variant="danger"
              icon={<IconTrash size={16} />}
              onClick={async () => {
                const ok = await askConfirm({
                  title: 'Clear all data?',
                  message: 'Every layout, product, stock record, picking list and session on this device will be permanently deleted. This cannot be undone.',
                  confirmLabel: 'Clear all data',
                });
                if (!ok) return;
                await store().clearAll();
                toast('All data cleared.');
              }}
            >
              Clear all data
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function WarehouseConfig() {
  const warehouse = useActiveWarehouse();
  const blocks = useStore((s) => s.blocks.filter((b) => b.warehouseId === warehouse?.id).length);
  const store = useStore.getState;
  const toast = useUi((s) => s.toast);
  const [name, setName] = useState(warehouse?.name ?? '');
  const [prevId, setPrevId] = useState(warehouse?.id);
  if (prevId !== warehouse?.id) {
    setPrevId(warehouse?.id);
    setName(warehouse?.name ?? '');
  }
  return (
    <Card title="Warehouse configuration" icon={<IconSliders size={17} />} description="Applies to the active layout.">
      {!warehouse ? (
        <p className="text-sm text-slate-500">No layout yet. Create one on the Warehouse Map.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Layout name">
              <Input
                value={name}
                aria-label="Active layout name"
                onChange={(e) => setName(e.target.value)}
                onBlur={() => store().renameWarehouse(warehouse.id, name)}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </Field>
            <Field label="Floors per new block" hint="Existing blocks keep their floors.">
              <NumberInput
                aria-label="Default floors per new block"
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
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600 ring-1 ring-inset ring-slate-200/70">
            <span className="num">
              Grid <strong className="font-semibold text-slate-900">{warehouse.width} × {warehouse.height}</strong> cells · {blocks} blocks ·{' '}
              {warehouse.points.length} entrance/exit point(s)
            </span>
            <Button size="sm" variant="secondary" className="ml-auto" icon={<IconMap size={14} />} onClick={() => useUi.getState().navigate('map')}>
              Open layout editor
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
