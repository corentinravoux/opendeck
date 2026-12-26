// The right-click menu of the canvas (also Shift+F10 or the Menu key): actions on the selected
// blocks, or on the slide when the click is on empty space. Everything is in this one menu, no
// submenus: centring and aligning are rows of icon buttons. Arrow keys move through it, Escape
// or a click elsewhere closes it.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Icon, type IconName } from "../app/icons";
import { findBlock, isLocked } from "../model/ops";
import { preCode } from "../model/code";
import { act, unlocked } from "./actions";
import { copyFromMenu, hasMemoryClip, pasteFromMenu } from "./clipboard";
import type { Editor } from "./store";

/** An action, in words; with `row`, a labelled row of icon buttons (its own `run` unused). */
export interface Item { label: string; icon?: IconName; kbd?: string; run?: () => void; disabled?: boolean; row?: Item[] }
export type Entry = Item | "sep";

/** What the menu offers for the current selection. */
export function menuEntries(editor: Editor, at: [number, number], hooks: {
  editText: (id: string) => void; editCode: (id: string) => void; editMaths: (id: string) => void; newTextAt: (at: [number, number]) => void;
}): Entry[] {
  const sel = editor.selection.value;
  const paste: Item = { label: "Paste", kbd: "Ctrl+V", disabled: !hasMemoryClip(), run: () => void pasteFromMenu(editor) };
  if (!sel.length) {
    return [
      paste,
      { label: "New text here", run: () => hooks.newTextAt(at) },
      { label: "Select all", kbd: "Ctrl+A", run: () => act.selectAll(editor) },
    ];
  }
  const blocks = sel.map((id) => findBlock(editor.slide, id)).filter((b) => !!b);
  const single = blocks.length === 1 ? blocks[0] : null;
  const free = unlocked(editor).length;
  const allLocked = blocks.every(isLocked);
  const clip = editor.styleClip.value;
  const entries: Entry[] = [];
  if (single?.type === "text" && !isLocked(single)) entries.push({ label: "Edit text", kbd: "Double-click", run: () => hooks.editText(single.id) }, "sep");
  if (single?.type === "math") entries.push({ label: "Edit maths", run: () => hooks.editMaths(single.id) }, "sep");
  if (single?.type === "code" && !isLocked(single)) entries.push({ label: "Edit code", kbd: "Double-click", run: () => hooks.editCode(single.id) }, "sep");
  if (single?.type === "image" && !isLocked(single)) entries.push({ label: "Replace image…", run: () => void act.replaceImage(editor) }, "sep");
  if (single && preCode(single) && !isLocked(single)) entries.push({ label: "Convert to code block", run: () => act.convertToCode(editor) }, "sep");
  entries.push(
    { label: "Cut", kbd: "Ctrl+X", disabled: !free, run: () => copyFromMenu(editor, true) },
    { label: "Copy", kbd: "Ctrl+C", run: () => copyFromMenu(editor, false) },
    paste,
    { label: "Duplicate", kbd: "Ctrl+D", run: () => act.duplicate(editor) },
    { label: "Delete", kbd: "Del", disabled: !free, run: () => act.remove(editor) },
    "sep",
    { label: "Bring to front", kbd: "Ctrl+]", run: () => act.arrange(editor, "front") },
    { label: "Bring forward", kbd: "]", run: () => act.arrange(editor, "forward") },
    { label: "Send backward", kbd: "[", run: () => act.arrange(editor, "backward") },
    { label: "Send to back", kbd: "Ctrl+[", run: () => act.arrange(editor, "back") },
    "sep",
    { label: "Centre on the slide", disabled: !free, row: [
      { label: "Centre horizontally on the slide", icon: "edgeHCentre", run: () => act.centre(editor, "x") },
      { label: "Centre vertically on the slide", icon: "edgeVCentre", run: () => act.centre(editor, "y") },
      { label: "Centre on the slide, both ways", icon: "centre", run: () => act.centre(editor, "both") },
    ] },
  );
  if (sel.length > 1) {
    entries.push(
      { label: "Align", disabled: free < 2, row: [
        { label: "Align left edges", icon: "edgeLeft", run: () => act.align(editor, "left") },
        { label: "Align centres horizontally", icon: "edgeHCentre", run: () => act.align(editor, "hcentre") },
        { label: "Align right edges", icon: "edgeRight", run: () => act.align(editor, "right") },
        { label: "Align top edges", icon: "edgeTop", run: () => act.align(editor, "top") },
        { label: "Align middles vertically", icon: "edgeVCentre", run: () => act.align(editor, "vcentre") },
        { label: "Align bottom edges", icon: "edgeBottom", run: () => act.align(editor, "bottom") },
      ] },
      { label: "Space evenly", disabled: free < 3, row: [
        { label: "Space evenly across", icon: "spreadX", run: () => act.distribute(editor, "x") },
        { label: "Space evenly down", icon: "spreadY", run: () => act.distribute(editor, "y") },
      ] },
    );
  }
  entries.push("sep");
  if (sel.length > 1) entries.push({ label: "Group", kbd: "Ctrl+G", disabled: free < 2, run: () => act.group(editor) });
  if (single?.type === "group") entries.push({ label: "Ungroup", kbd: "Ctrl+Shift+G", run: () => act.ungroup(editor) });
  entries.push(
    { label: allLocked ? "Unlock" : "Lock", kbd: "Ctrl+L", run: () => act.lock(editor, !allLocked) },
    { label: "Copy style", kbd: "Ctrl+Alt+C", disabled: !single, run: () => act.copyStyle(editor) },
    { label: "Paste style", kbd: "Ctrl+Alt+V", disabled: !clip || !free, run: () => act.pasteStyle(editor) },
  );
  return entries;
}

function List({ entries, onClose }: { entries: Entry[]; onClose: () => void }) {
  return (
    <div class="look look-list od-menu od-ctx od-pop" role="menu">
      {entries.map((e) => e === "sep" ? <div class="od-menu-sep" role="separator" /> : e.row ? (
        <div class="od-ctx-icons" role="group" aria-label={e.label}>
          <span class="look-muted">{e.label}</span>
          {e.row.map((b) => (
            <button type="button" class="look-tool" role="menuitem" aria-label={b.label} data-tip={b.label} disabled={e.disabled || b.disabled}
              onClick={() => { onClose(); b.run?.(); }}><Icon name={b.icon!} size={20} /></button>
          ))}
        </div>
      ) : (
        <button type="button" class="look-menu" role="menuitem" disabled={e.disabled} onClick={() => { onClose(); e.run?.(); }}>
          <span>{e.label}</span>
          {e.kbd && <kbd>{e.kbd}</kbd>}
        </button>
      ))}
    </div>
  );
}

export function ContextMenu({ x, y, entries, onClose }: { x: number; y: number; entries: Entry[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  useLayoutEffect(() => {
    // keep the menu inside the window
    const r = box.current!.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(x, innerWidth - r.width - 8)), y: Math.max(8, Math.min(y, innerHeight - r.height - 8)) });
  }, [x, y]);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus();
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && onClose();
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); return; }
      const next = e.key === "ArrowDown" || e.key === "ArrowRight", prev = e.key === "ArrowUp" || e.key === "ArrowLeft";
      if (!next && !prev) return;
      // move through the items, the icon buttons of a row one by one
      e.preventDefault();
      e.stopPropagation();
      const items = [...(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])];
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (next ? 1 : items.length - 1)) % items.length]?.focus();
    };
    addEventListener("pointerdown", away, true);
    addEventListener("keydown", keys, true);
    addEventListener("blur", onClose);
    return () => { removeEventListener("pointerdown", away, true); removeEventListener("keydown", keys, true); removeEventListener("blur", onClose); };
  }, []);
  return (
    <div class="od-ctx-host" ref={box} style={{ left: `${pos.x}px`, top: `${pos.y}px` }} onContextMenu={(e) => e.preventDefault()}>
      <List entries={entries} onClose={onClose} />
    </div>
  );
}
