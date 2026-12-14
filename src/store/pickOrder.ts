import { useMemo } from 'react';
import seed from '../domain/pickOrder/defaultLayout.json';
import { clean, type PoLayout } from '../domain/pickOrder/model';
import { useStore } from './useStore';

/** The built-in saved order (96 products; categories Dog, L and ml), used until the list is changed. */
export const seedLayout = (): PoLayout => clean(seed.layout);

/** The pick-order list, kept in the app's settings record (so backups and restores include it). */
export function usePickOrderLayout(): PoLayout {
  const stored = useStore((s) => s.settings.pickOrder);
  // clean(): the record may come from a restored backup file
  return useMemo(() => (stored && Array.isArray(stored.layout) ? clean(stored.layout) : seedLayout()), [stored]);
}

export function savePickOrder(layout: PoLayout) {
  useStore.getState().updateSettings({ pickOrder: { layout, updatedAt: Date.now() } });
}
