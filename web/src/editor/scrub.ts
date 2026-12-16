// Number fields of the side panel that also slide, as in slides.com: drag one sideways to change
// its value (the field's width covers its whole range), click it to type a value. The field is
// filled up to where its value sits in that range.
import { useRef } from "preact/hooks";

/** The range a field slides over, and the rounding of the values it gives (default 1). */
export interface Range { min: number; max: number; round?: number }

/** Props for the field's outer element (it holds the <input>), and its extra class. */
export function useScrub(value: number | null, range: Range | undefined, onChange: (v: number) => void) {
  const drag = useRef<{ x: number; from: number; last: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  if (!range) return { props: {}, cls: "" };
  const { min, max, round = 1 } = range;
  const fill = value === null ? 0 : Math.max(0, Math.min(1, (value - min) / (max - min)));
  const input = (e: Event) => (e.currentTarget as HTMLElement).querySelector("input");
  const props = {
    style: { "--fill": `${(fill * 100).toFixed(1)}%` },
    onPointerDown: (e: PointerEvent) => {
      const el = input(e);
      // typing in it already, or a button inside (presets, clear): left to them
      if (e.button !== 0 || !el || document.activeElement === el || (e.target as Element).closest("button")) return;
      drag.current = { x: e.clientX, from: value ?? NaN, last: value ?? NaN, moved: false };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    // no focus and no text selection on press: a drag slides, a click focuses on release
    onMouseDown: (e: MouseEvent) => { if (drag.current) e.preventDefault(); },
    onPointerMove: (e: PointerEvent) => {
      const d = drag.current;
      if (!d || Number.isNaN(d.from)) return; // "auto", "Mixed": typed only
      const dx = e.clientX - d.x;
      if (!d.moved && Math.abs(dx) < 3) return;
      d.moved = true;
      const width = (e.currentTarget as HTMLElement).clientWidth || 1;
      const raw = d.from + (dx / width) * (max - min);
      const v = +Math.min(max, Math.max(min, Math.round(raw / round) * round)).toFixed(6);
      if (v !== d.last) { d.last = v; onChange(v); }
    },
    onPointerUp: (e: PointerEvent) => {
      const d = drag.current;
      drag.current = null;
      dragged.current = !!d?.moved;
      if (!d || d.moved) return;
      const el = input(e);
      el?.focus();
      el?.select();
    },
    // the click ending a drag must not reach the <label> around the field, which would focus it
    onClick: (e: MouseEvent) => { if (dragged.current) { dragged.current = false; e.preventDefault(); } },
    onPointerCancel: () => { drag.current = null; },
  };
  return { props, cls: " od-slider" };
}
