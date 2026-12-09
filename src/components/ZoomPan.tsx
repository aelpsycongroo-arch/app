import { IconFit, IconMinus, IconPlus } from './icons';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { cx } from './ui';

interface View {
  s: number;
  tx: number;
  ty: number;
}

export interface ZoomPanProps {
  /** Natural (scale 1) pixel size of the content. */
  contentWidth: number;
  contentHeight: number;
  /** Re-fit the content whenever this changes (e.g. layout id or grid size). */
  fitKey?: string;
  /**
   * Whether a single pointer pressed at this content position (natural px) should pan
   * the view instead of reaching the content (e.g. empty floor with the Select tool).
   */
  canPanAt?: (x: number, y: number) => boolean;
  /** A single-pointer pan that did not move (a tap on empty space). */
  onPanTap?: () => void;
  /** A two-finger gesture started: cancel any half-done tool action. */
  onGestureStart?: () => void;
  /** Extra overlay content (positioned absolutely inside the viewport). */
  overlay?: ReactNode;
  className?: string;
  children: ReactNode;
}

const MIN_SCALE = 0.08;
const MAX_SCALE = 4;
const PAD = 12;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

type Gesture =
  | { kind: 'none' }
  | { kind: 'content' }
  | { kind: 'pan'; startX: number; startY: number; view: View; moved: boolean }
  | { kind: 'pinch'; dist: number; midX: number; midY: number; view: View }
  | { kind: 'drain' };

/**
 * A fixed-size viewport that shows its content scaled and panned. Two fingers pinch-zoom and move
 * the view; the mouse wheel zooms around the cursor; a single pointer reaches the content unless
 * `canPanAt` claims it for panning.
 */
export function ZoomPan(props: ZoomPanProps) {
  const { contentWidth: cw, contentHeight: ch } = props;
  const boxRef = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<View>({ s: 1, tx: PAD, ty: PAD });
  const viewRef = useRef(view);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture>({ kind: 'none' });
  const fitted = useRef<string | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const setView = useCallback((v: View) => {
    viewRef.current = v;
    setViewState(v);
  }, []);

  const local = (clientX: number, clientY: number) => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };

  const fit = useCallback(() => {
    const el = boxRef.current;
    if (!el || !cw || !ch) return;
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (W < 20 || H < 20) return;
    const s = clamp(Math.min((W - PAD * 2) / cw, (H - PAD * 2) / ch), MIN_SCALE, MAX_SCALE);
    setView({ s, tx: (W - cw * s) / 2, ty: Math.max(PAD, (H - ch * s) / 2) });
  }, [cw, ch, setView]);

  const zoomAt = useCallback(
    (factor: number, px?: number, py?: number) => {
      const el = boxRef.current;
      if (!el) return;
      const v = viewRef.current;
      const x = px ?? el.clientWidth / 2;
      const y = py ?? el.clientHeight / 2;
      const s = clamp(v.s * factor, MIN_SCALE, MAX_SCALE);
      const k = s / v.s;
      setView({ s, tx: x - (x - v.tx) * k, ty: y - (y - v.ty) * k });
    },
    [setView],
  );

  // Fit on first layout and whenever the content identity changes.
  const key = `${props.fitKey ?? ''}|${cw}x${ch}`;
  useLayoutEffect(() => {
    if (fitted.current === key) return;
    fitted.current = key;
    fit();
  }, [key, fit]);

  // Fit once the viewport gets a real size (it may mount at 0×0), and keep the view on screen on resize.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let last = { w: el.clientWidth, h: el.clientHeight };
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if ((last.w < 20 || last.h < 20) && w >= 20 && h >= 20) fit();
      last = { w, h };
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  // Wheel zoom (needs a non-passive listener to stop the page from scrolling).
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e.clientX, e.clientY);
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(Math.exp(-delta * 0.0015), p.x, p.y);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    const pa = local(a.x, a.y);
    const pb = local(b.x, b.y);
    gesture.current = {
      kind: 'pinch',
      dist: Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y)),
      midX: (pa.x + pb.x) / 2,
      midY: (pa.y + pb.y) / 2,
      view: viewRef.current,
    };
  };

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Clicks on overlay controls are ordinary clicks.
    if ((e.target as HTMLElement).closest('[data-zoompan-ui]')) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (pointers.current.size >= 2) {
      e.stopPropagation();
      e.preventDefault();
      if (g.kind !== 'pinch') propsRef.current.onGestureStart?.();
      try {
        boxRef.current!.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      startPinch();
      return;
    }
    const p = local(e.clientX, e.clientY);
    const v = viewRef.current;
    const cx = (p.x - v.tx) / v.s;
    const cy = (p.y - v.ty) / v.s;
    const outside = cx < 0 || cy < 0 || cx >= cw || cy >= ch;
    const wantsPan = e.button === 1 || outside || propsRef.current.canPanAt?.(cx, cy);
    if (wantsPan) {
      e.stopPropagation();
      e.preventDefault();
      boxRef.current!.setPointerCapture(e.pointerId);
      gesture.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, view: v, moved: false };
    } else {
      gesture.current = { kind: 'content' };
    }
  };

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (g.kind === 'pan') {
      e.stopPropagation();
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      if (!g.moved && Math.hypot(dx, dy) < 4) return;
      g.moved = true;
      setView({ s: g.view.s, tx: g.view.tx + dx, ty: g.view.ty + dy });
    } else if (g.kind === 'pinch') {
      e.stopPropagation();
      const pts = [...pointers.current.values()];
      if (pts.length < 2) return;
      const pa = local(pts[0].x, pts[0].y);
      const pb = local(pts[1].x, pts[1].y);
      const dist = Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y));
      const midX = (pa.x + pb.x) / 2;
      const midY = (pa.y + pb.y) / 2;
      const s = clamp(g.view.s * (dist / g.dist), MIN_SCALE, MAX_SCALE);
      // Keep the content point that was under the starting midpoint under the current midpoint.
      const ox = (g.midX - g.view.tx) / g.view.s;
      const oy = (g.midY - g.view.ty) / g.view.s;
      setView({ s, tx: midX - ox * s, ty: midY - oy * s });
    } else if (g.kind === 'drain') {
      e.stopPropagation();
    }
  };

  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g.kind === 'pan') {
      e.stopPropagation();
      if (!g.moved && e.type === 'pointerup') propsRef.current.onPanTap?.();
    } else if (g.kind === 'pinch' || g.kind === 'drain') {
      e.stopPropagation();
    }
    if (pointers.current.size === 0) gesture.current = { kind: 'none' };
    else if (g.kind === 'pinch') {
      if (pointers.current.size >= 2) startPinch();
      else gesture.current = { kind: 'drain' };
    }
  };

  const pct = Math.round(view.s * 100);

  return (
    <div
      ref={boxRef}
      data-testid="map-viewport"
      className={cx('relative touch-none select-none overflow-hidden bg-[#f0f0f4]', props.className)}
      style={{ backgroundImage: 'radial-gradient(#d6d6e0 1px, transparent 1px)', backgroundSize: '16px 16px' }}
      onPointerDownCapture={onDown}
      onPointerMoveCapture={onMove}
      onPointerUpCapture={onUp}
      onPointerCancelCapture={onUp}
    >
      <div
        className="absolute left-0 top-0 origin-top-left"
        style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`, width: cw, height: ch }}
      >
        {props.children}
      </div>
      {props.overlay}
      <div
        data-zoompan-ui
        className="absolute right-2.5 top-2.5 flex items-center rounded-lg bg-white/95 p-0.5 shadow-pop ring-1 ring-slate-200/90 backdrop-blur"
      >
        <ZoomBtn label="Zoom out" onClick={() => zoomAt(1 / 1.25)}>
          <IconMinus size={16} />
        </ZoomBtn>
        <span className="num w-11 text-center text-[11px] font-semibold text-slate-600" data-testid="zoom-level">
          {pct}%
        </span>
        <ZoomBtn label="Zoom in" onClick={() => zoomAt(1.25)}>
          <IconPlus size={16} />
        </ZoomBtn>
        <span className="mx-0.5 h-5 w-px bg-slate-200" />
        <button
          type="button"
          onClick={fit}
          title="Fit the whole layout"
          className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 active:bg-slate-200"
        >
          <IconFit size={15} />
          Fit
        </button>
      </div>
    </div>
  );
}

function ZoomBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      title={label}
      className="flex h-8 w-8 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 active:bg-slate-200"
    >
      {children}
    </button>
  );
}
