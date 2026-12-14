import { useMemo } from 'react';
import { IconAlert, IconMap } from '../../components/icons';
import { Button, Callout } from '../../components/ui';
import { outgoingLocations, type OutLocation } from '../../domain/dispatch';
import { useActiveWarehouse, useStore } from '../../store/useStore';
import { useUi } from '../../store/ui';

export type Toast = (t: string, tone?: 'info' | 'error' | 'success') => void;

/** The active warehouse and the floors of its outgoing blocks. */
export function useOutgoing(): { warehouseId: string | null; locations: OutLocation[] } {
  const warehouse = useActiveWarehouse();
  const blocks = useStore((s) => s.blocks);
  const locations = useMemo(() => (warehouse ? outgoingLocations(blocks, warehouse.id) : []), [blocks, warehouse]);
  return { warehouseId: warehouse?.id ?? null, locations };
}

export function NoOutgoing({ warehouseId, className }: { warehouseId: string | null; className?: string }) {
  const navigate = useUi((s) => s.navigate);
  return (
    <Callout tone="warning" icon={<IconAlert size={16} />} className={className} title={warehouseId ? 'No outgoing blocks yet' : 'No warehouse yet'}>
      <p className="mt-0.5">
        {warehouseId
          ? 'On the Map, open the block goods leave from and switch on “Outgoing block”. Dispatches take stock from it and returns go back to it.'
          : 'Create a warehouse layout on the Map first.'}
      </p>
      <Button size="sm" className="mt-2" icon={<IconMap size={14} />} onClick={() => navigate('map')}>
        Open the Map
      </Button>
    </Callout>
  );
}

export const fmt = (n: number) => n.toLocaleString();

/** "Mon, 14 Dec 2026" for a YYYY-MM-DD day. */
export function formatDay(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export const formatTime = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export const plural = (n: number, word: string) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
export const units = (n: number) => plural(n, 'unit');
