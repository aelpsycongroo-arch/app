import { create } from 'zustand';

export type Page = 'map' | 'products' | 'import' | 'route' | 'order' | 'worker' | 'settings';
export const PAGES: { id: Page; label: string; short: string; description: string }[] = [
  { id: 'map', label: 'Warehouse Map', short: 'Map', description: 'Layout, blocks and stock' },
  { id: 'products', label: 'Products', short: 'Products', description: 'Catalog and locations' },
  { id: 'import', label: 'Import Picking List', short: 'Import', description: 'Spreadsheet to picking list' },
  { id: 'route', label: 'Picking Route', short: 'Route', description: 'Planned walking route' },
  { id: 'order', label: 'Pick Order', short: 'Order', description: 'Shelf order and document sorting' },
  { id: 'worker', label: 'Worker Mode', short: 'Picking', description: 'Step-by-step picking' },
  { id: 'settings', label: 'Settings', short: 'Settings', description: 'Preferences and data' },
];

const LEGEND_KEY = 'wb.showLegend';
const COLORS_KEY = 'wb.colorBlocks';
const readColorsPref = () => {
  try {
    return localStorage.getItem(COLORS_KEY) !== '0';
  } catch {
    return true;
  }
};
const readLegendPref = () => {
  try {
    return localStorage.getItem(LEGEND_KEY) !== '0';
  } catch {
    return true;
  }
};

export interface GhostRect {
  x: number;
  y: number;
  w: number;
  h: number;
  valid: boolean;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error' | 'success';
}

interface UiState {
  page: Page;
  selectedPickListId: string | null;
  activeSessionId: string | null;
  toasts: Toast[];
  /** Where "Copy block" would place copies; drawn on the map as a preview. */
  copyPreview: GhostRect[] | null;
  /** Map preference (this device only): show the colour legend under the map. */
  showLegend: boolean;
  setShowLegend(v: boolean): void;
  /** Map preference (this device only): blocks sharing a product share a colour. */
  colorBlocks: boolean;
  setColorBlocks(v: boolean): void;
  setCopyPreview(r: GhostRect[] | null): void;
  navigate(page: Page): void;
  setSelectedPickList(id: string | null): void;
  setActiveSession(id: string | null): void;
  toast(text: string, tone?: Toast['tone']): void;
}

const pageFromHash = (): Page => {
  const h = typeof location === 'undefined' ? '' : location.hash.replace(/^#\/?/, '');
  return PAGES.some((p) => p.id === h) ? (h as Page) : 'map';
};

let toastId = 0;

export const useUi = create<UiState>()((set, get) => ({
  page: pageFromHash(),
  selectedPickListId: null,
  activeSessionId: null,
  toasts: [],
  copyPreview: null,
  showLegend: readLegendPref(),
  setShowLegend(v) {
    try {
      localStorage.setItem(LEGEND_KEY, v ? '1' : '0');
    } catch {
      /* private mode */
    }
    set({ showLegend: v });
  },
  colorBlocks: readColorsPref(),
  setColorBlocks(v) {
    try {
      localStorage.setItem(COLORS_KEY, v ? '1' : '0');
    } catch {
      /* private mode */
    }
    set({ colorBlocks: v });
  },
  setCopyPreview(r) {
    set({ copyPreview: r });
  },
  navigate(page) {
    if (location.hash !== `#/${page}`) location.hash = `#/${page}`;
    set({ page });
  },
  setSelectedPickList(id) {
    set({ selectedPickListId: id });
  },
  setActiveSession(id) {
    set({ activeSessionId: id });
  },
  toast(text, tone = 'info') {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text, tone }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), tone === 'error' ? 5000 : 3000);
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => useUi.setState({ page: pageFromHash() }));
}
