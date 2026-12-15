// Keyboard shortcuts of the editor (slides.com's layout, see the editor spec).
// Letters are matched on event.key, so they follow the keyboard layout (AZERTY included);
// the bracket shortcuts also have Ctrl(+Shift)+Arrow alternatives, since brackets need AltGr
// on AZERTY.
import type { ZMove } from "../model/ops";
import { act, unlocked } from "./actions";
import { blocksOf } from "../model/ops";
import type { Editor } from "./store";

const typing = (e: KeyboardEvent) =>
  (e.target as HTMLElement).closest("input, textarea, [contenteditable=true], [contenteditable='']");

export function handleKey(editor: Editor, e: KeyboardEvent, slideCount: number): boolean {
  if (typing(e)) return false;
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const sel = editor.selection.value;
  const cur = editor.current.value;

  if (ctrl && key === "z" && !e.shiftKey) { editor.undo(); return true; }
  if (ctrl && (key === "y" || (key === "z" && e.shiftKey))) { editor.redo(); return true; }
  if (ctrl && key === "s") { void editor.save(true); return true; }
  if (ctrl && key === "a") { act.selectAll(editor); return true; }
  // style: by physical key, since Ctrl+Alt is AltGr on many layouts
  if (ctrl && e.altKey && e.code === "KeyC") { act.copyStyle(editor); return true; }
  if (ctrl && e.altKey && e.code === "KeyV") { act.pasteStyle(editor); return true; }
  if (!ctrl && (key === "+" || key === "=")) { editor.zoom.value = Math.min(4, editor.zoom.value * 1.25); return true; }
  if (!ctrl && key === "-") { editor.zoom.value = Math.max(0.25, editor.zoom.value / 1.25); return true; }
  if (!ctrl && key === "0") { editor.zoom.value = 1; return true; }
  if (key === "Escape") { editor.tool.value = null; editor.selection.value = []; editor.menu.value = null; return true; }
  if (!ctrl && !e.altKey && (key === "l" || key === "a" || key === "p") && !sel.length) {
    const tool = key === "l" ? "line" : key === "a" ? "arrow" : "pen";
    editor.tool.value = editor.tool.value === tool ? null : tool;
    return true;
  }
  if (key === "Tab" && !ctrl && !e.altKey && (document.activeElement === document.body || !document.activeElement)) {
    // keyboard selection: Tab / Shift+Tab go through the slide's blocks, top-left first
    const ids = unlocked(editor, blocksOf(editor.slide.items).map((b) => b.id));
    const boxes = editor.measure?.(ids) ?? {};
    ids.sort((a, b) => ((boxes[a]?.top ?? 0) - (boxes[b]?.top ?? 0)) || ((boxes[a]?.left ?? 0) - (boxes[b]?.left ?? 0)));
    if (!ids.length) return false;
    const at = sel.length ? ids.indexOf(sel[sel.length - 1]) : -1;
    editor.selection.value = [ids[(at + (e.shiftKey ? ids.length - 1 : 1) + (at < 0 && e.shiftKey ? 1 : 0)) % ids.length]];
    return true;
  }
  if (key === "ContextMenu" || (e.shiftKey && key === "F10")) {
    // the menu of the selection, at its centre (of the slide when nothing is selected)
    const boxes = sel.length ? editor.measure?.(sel) : null;
    const host = document.querySelector(".od-canvas-slide")?.getBoundingClientRect();
    if (host) {
      const scale = host.width / editor.deck.meta.width;
      const b = boxes ? Object.values(boxes) : [];
      const cx = b.length ? (Math.min(...b.map((x) => x.left)) + Math.max(...b.map((x) => x.left + x.width))) / 2 : editor.deck.meta.width / 2;
      const cy = b.length ? (Math.min(...b.map((x) => x.top)) + Math.max(...b.map((x) => x.top + x.height))) / 2 : editor.deck.meta.height / 2;
      editor.menu.value = { x: host.left + cx * scale, y: host.top + cy * scale, at: [cx, cy] };
    }
    return true;
  }

  if (sel.length) {
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (key in arrows && !ctrl) {
      const step = e.shiftKey ? 10 : 1;
      act.nudge(editor, arrows[key][0] * step, arrows[key][1] * step);
      return true;
    }
    if (key === "Delete" || key === "Backspace") { act.remove(editor); return true; }
    if (ctrl && key === "l") { act.lock(editor); return true; }
    if (ctrl && key === "g" && !e.shiftKey && sel.length > 1) { act.group(editor); return true; }
    if (ctrl && key === "g" && e.shiftKey) { act.ungroup(editor); return true; }
    if (ctrl && key === "d") { act.duplicate(editor); return true; }
    const z: ZMove | null =
      (ctrl && key === "]") || (ctrl && e.shiftKey && key === "ArrowUp") ? "front" :
      (ctrl && key === "[") || (ctrl && e.shiftKey && key === "ArrowDown") ? "back" :
      (!ctrl && key === "]") || (ctrl && key === "ArrowUp") ? "forward" :
      (!ctrl && key === "[") || (ctrl && key === "ArrowDown") ? "backward" : null;
    if (z) { act.arrange(editor, z); return true; }
  } else {
    const nav: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 };
    if (key in nav) { editor.flushText?.(); editor.current.value = Math.max(0, Math.min(slideCount - 1, cur + nav[key])); return true; }
    if (key === "Home") { editor.current.value = 0; return true; }
    if (key === "End") { editor.current.value = slideCount - 1; return true; }
  }
  return false;
}
