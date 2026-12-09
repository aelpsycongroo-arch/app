import { useEffect, useState, type CSSProperties, type RefObject } from 'react';

const isField = (el: EventTarget | null): el is HTMLElement =>
  el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

/**
 * Keeps a phone bottom sheet usable with the on-screen keyboard:
 * - sits on top of the keyboard even where the browser only shrinks the *visual* viewport,
 * - grows to almost full height while the keyboard is open (judged from the viewport height, not
 *   from focus, so tapping a button after typing does not shrink the sheet under the finger),
 * - scrolls the focused field into the middle of the sheet.
 * Returns inline styles for the sheet (empty on large screens or when closed).
 */
export function useSheetKeyboard(ref: RefObject<HTMLElement | null>, open: boolean): CSSProperties {
  const [vv, setVv] = useState(() => readViewport());
  const [wide, setWide] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(min-width: 1024px)').matches);

  useEffect(() => {
    const mq = matchMedia('(min-width: 1024px)');
    const onMq = () => setWide(mq.matches);
    mq.addEventListener('change', onMq);
    const v = window.visualViewport;
    const onVv = () => setVv(readViewport());
    v?.addEventListener('resize', onVv);
    v?.addEventListener('scroll', onVv);
    window.addEventListener('resize', onVv);
    return () => {
      mq.removeEventListener('change', onMq);
      v?.removeEventListener('resize', onVv);
      v?.removeEventListener('scroll', onVv);
      window.removeEventListener('resize', onVv);
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || !open) return;
    let timer = 0;
    const reveal = (target: HTMLElement) => {
      window.clearTimeout(timer);
      // Wait for the keyboard to finish opening and the sheet to resize.
      timer = window.setTimeout(() => {
        // Search boxes go to the top so their result list has room below them.
        const block = target instanceof HTMLInputElement && target.type === 'search' ? 'start' : 'center';
        if (document.activeElement === target) target.scrollIntoView({ block, behavior: 'smooth' });
      }, 320);
    };
    const onIn = (e: FocusEvent) => {
      if (isField(e.target)) reveal(e.target);
    };
    const onResize = () => {
      const a = document.activeElement;
      if (isField(a) && el.contains(a)) reveal(a);
    };
    el.addEventListener('focusin', onIn);
    window.visualViewport?.addEventListener('resize', onResize);
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('focusin', onIn);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.removeEventListener('resize', onResize);
    };
  }, [ref, open]);

  if (!open || wide) return {};
  const visible = vv.height;
  return {
    // Above the keyboard when it overlays the page, else above the bottom navigation (hidden while typing).
    bottom: vv.keyboard || 'var(--bottomnav-h, 0px)',
    maxHeight: vv.keyboardOpen
      ? `calc(${visible}px - var(--header-h, 52px) - 8px)`
      : `calc(${Math.round(visible * 0.62)}px - var(--bottomnav-h, 0px) / 2)`,
  };
}

/** Tallest viewport seen at the current width: the height with the keyboard closed. */
let base = { width: 0, height: 0 };

function readViewport() {
  if (typeof window === 'undefined') return { height: 800, keyboard: 0, keyboardOpen: false };
  const v = window.visualViewport;
  const height = v ? v.height : window.innerHeight;
  // Part of the layout viewport hidden under the keyboard (0 when the page itself was resized).
  const keyboard = v ? Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop)) : 0;
  if (window.innerWidth !== base.width) base = { width: window.innerWidth, height };
  else base.height = Math.max(base.height, height);
  return { height, keyboard: keyboard > 40 ? keyboard : 0, keyboardOpen: height < base.height - 120 };
}
