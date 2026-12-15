// The right-click menu of the canvas (also Shift+F10 or the Menu key): actions on the selected
// blocks, or on the slide when the click is on empty space. Arrow keys move through it, → and
// ← open and close a submenu, Escape or a click elsewhere closes it.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Icon, type IconName } from "../app/icons";
import { findBlock, isLocked } from "../model/ops";
import { preCode } from "../model/code";
import { act, unlocked } from "./actions";
import { copyFromMenu, hasMemoryClip, pasteFromMenu } from "./clipboard";
import type { Editor } from "./store";

export interface Item { label: string; icon?: IconName; kbd?: string; run?: () => void; disabled?: boolean; sub?: Entry[] }
export type Entry = Item | "sep";

/** What the menu offers for the current selection. */
export function menuEntries(editor: Editor, at: [number, number], hooks: {
  editText: (id: string) => void; editCode: (id: string) => void; editMaths: (id: string) => void; newTextAt: (at: [number, number]) => void;
}): Entry[] {
  const sel = editor.selection.value;
  const paste: Item = { label: "Paste", icon: "paste", kbd: "Ctrl+V", disabled: !hasMemoryClip(), run: () => void pasteFromMenu(editor) };
  if (!sel.length) {
    return [
      paste,
      { label: "New text here", icon: "text", run: () => hooks.newTextAt(at) },
      { label: "Select all", icon: "selectAll", kbd: "Ctrl+A", run: () => act.selectAll(editor) },
    ];
  }
  const blocks = sel.map((id) => findBlock(editor.slide, id)).filter((b) => !!b);
  const single = blocks.length === 1 ? blocks[0] : null;
  const free = unlocked(editor).length;
  const allLocked = blocks.every(isLocked);
  const clip = editor.styleClip.value;
  const entries: Entry[] = [];
  if (single?.type === "text" && !isLocked(single)) entries.push({ label: "Edit text", icon: "text", kbd: "Double-click", run: () => hooks.editText(single.id) }, "sep");
  if (single?.type === "math") entries.push({ label: "Edit maths", icon: "sigma", run: () => hooks.editMaths(single.id) }, "sep");
  if (single?.type === "code" && !isLocked(single)) entries.push({ label: "Edit code", icon: "code", kbd: "Double-click", run: () => hooks.editCode(single.id) }, "sep");
  if (single?.type === "image" && !isLocked(single)) entries.push({ label: "Replace image…", icon: "image", run: () => void act.replaceImage(editor) }, "sep");
  if (single && preCode(single) && !isLocked(single)) entries.push({ label: "Convert to code block", icon: "code", run: () => act.convertToCode(editor) }, "sep");
  entries.push(
    { label: "Cut", icon: "cut", kbd: "Ctrl+X", disabled: !free, run: () => copyFromMenu(editor, true) },
    { label: "Copy", icon: "copy", kbd: "Ctrl+C", run: () => copyFromMenu(editor, false) },
    paste,
    { label: "Duplicate", icon: "copy", kbd: "Ctrl+D", run: () => act.duplicate(editor) },
    { label: "Delete", icon: "trash", kbd: "Del", disabled: !free, run: () => act.remove(editor) },
    "sep",
    { label: "Arrange", icon: "layers", sub: [
      { label: "Bring to front", kbd: "Ctrl+]", run: () => act.arrange(editor, "front") },
      { label: "Bring forward", kbd: "]", run: () => act.arrange(editor, "forward") },
      { label: "Send backward", kbd: "[", run: () => act.arrange(editor, "backward") },
      { label: "Send to back", kbd: "Ctrl+[", run: () => act.arrange(editor, "back") },
    ] },
    { label: "Centre on the slide", icon: "centre", disabled: !free, sub: [
      { label: "Horizontally", icon: "edgeHCentre", run: () => act.centre(editor, "x") },
      { label: "Vertically", icon: "edgeVCentre", run: () => act.centre(editor, "y") },
      { label: "Both", icon: "centre", run: () => act.centre(editor, "both") },
    ] },
  );
  if (sel.length > 1) {
    entries.push({ label: "Align and distribute", icon: "edgeLeft", disabled: free < 2, sub: [
      { label: "Left edges", icon: "edgeLeft", run: () => act.align(editor, "left") },
      { label: "Centres, horizontally", icon: "edgeHCentre", run: () => act.align(editor, "hcentre") },
      { label: "Right edges", icon: "edgeRight", run: () => act.align(editor, "right") },
      "sep",
      { label: "Top edges", icon: "edgeTop", run: () => act.align(editor, "top") },
      { label: "Middles, vertically", icon: "edgeVCentre", run: () => act.align(editor, "vcentre") },
      { label: "Bottom edges", icon: "edgeBottom", run: () => act.align(editor, "bottom") },
      "sep",
      { label: "Space evenly across", icon: "spreadX", disabled: free < 3, run: () => act.distribute(editor, "x") },
      { label: "Space evenly down", icon: "spreadY", disabled: free < 3, run: () => act.distribute(editor, "y") },
    ] });
  }
  entries.push("sep");
  if (sel.length > 1) entries.push({ label: "Group", icon: "group", kbd: "Ctrl+G", disabled: free < 2, run: () => act.group(editor) });
  if (single?.type === "group") entries.push({ label: "Ungroup", icon: "group", kbd: "Ctrl+Shift+G", run: () => act.ungroup(editor) });
  entries.push(
    { label: allLocked ? "Unlock" : "Lock", icon: allLocked ? "unlock" : "lock", kbd: "Ctrl+L", run: () => act.lock(editor, !allLocked) },
    { label: "Copy style", icon: "brush", kbd: "Ctrl+Alt+C", disabled: !single, run: () => act.copyStyle(editor) },
    { label: "Paste style", icon: "brush", kbd: "Ctrl+Alt+V", disabled: !clip || !free, run: () => act.pasteStyle(editor) },
  );
  return entries;
}

function List({ entries, onClose, sub = false }: { entries: Entry[]; onClose: () => void; sub?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [flip, setFlip] = useState(false);
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    if (!sub || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    if (r.right > innerWidth - 8) setFlip(true);
    // a submenu opened low on the screen moves up to stay inside the window
    if (r.bottom > innerHeight - 8) setLift(Math.min(r.bottom - (innerHeight - 8), r.top - 8));
  }, []);
  useEffect(() => { if (sub) ref.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus(); }, []);
  return (
    <div class={`od-menu od-ctx od-pop${sub ? " od-ctx-sub" : ""}${flip ? " flip" : ""}`} role="menu" ref={ref}
      style={lift ? { marginTop: `${-lift}px` } : undefined}>
      {entries.map((e, i) => e === "sep" ? <div class="od-menu-sep" role="separator" /> : (
        <div class="od-ctx-row" onMouseEnter={() => setOpen(e.sub && !e.disabled ? i : null)}>
          <button type="button" role="menuitem" disabled={e.disabled} aria-haspopup={e.sub ? "menu" : undefined}
            aria-expanded={e.sub ? open === i : undefined}
            onClick={() => { if (e.sub) setOpen(i); else { onClose(); e.run?.(); } }}
            onKeyDown={(k) => {
              if (k.key === "ArrowRight" && e.sub && !e.disabled) { k.preventDefault(); k.stopPropagation(); setOpen(i); }
            }}>
            {e.icon ? <Icon name={e.icon} size={16} /> : <span class="od-icon" style={{ width: "16px" }} />}
            <span>{e.label}</span>
            {e.kbd && <kbd>{e.kbd}</kbd>}
            {e.sub && <Icon name="right" size={12} />}
          </button>
          {e.sub && open === i && (
            <div onKeyDown={(k) => {
              if (k.key === "ArrowLeft") {
                k.preventDefault(); k.stopPropagation(); setOpen(null);
                (k.currentTarget.parentElement?.querySelector(":scope > button") as HTMLElement | null)?.focus();
              }
            }}><List entries={e.sub} onClose={onClose} sub /></div>
          )}
        </div>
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
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      // move through the items of the (sub)menu that has the focus
      const menu = (document.activeElement as HTMLElement | null)?.closest("[role=menu]") ?? box.current?.querySelector("[role=menu]");
      if (!menu) return;
      e.preventDefault();
      e.stopPropagation();
      const items = [...menu.querySelectorAll<HTMLElement>(":scope > .od-ctx-row > [role=menuitem]:not(:disabled)")];
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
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
