// Layers tab (Ctrl+O): the blocks of the current slide, topmost first.
import { blocksOf, isLocked, reorder, setLocked, zIndex } from "../model/ops";
import type { Block } from "../model/types";
import type { Editor } from "./store";
import { Icon, type IconName } from "../app/icons";

const ICON: Record<string, IconName> = { text: "text", code: "code", math: "sigma", image: "image", video: "video", shape: "shape", line: "line", drawing: "pen", group: "group" };

function summary(b: Block): string {
  const name = b.outer.attrs.find(([k]) => k === "data-name")?.[1] ?? b.type;
  const tpl = document.createElement("template");
  tpl.innerHTML = b.inner;
  const text = (b.type === "math" ? tpl.content.querySelector(".math-input")?.textContent : tpl.content.textContent) ?? "";
  return text.trim() ? text.trim().slice(0, 60) : name;
}

export function Layers({ editor }: { editor: Editor }) {
  const slide = editor.slide;
  if (!slide) return null;
  const blocks = blocksOf(slide.items).sort((a, b) => zIndex(b) - zIndex(a));
  const sel = editor.selection.value;
  const move = (id: string, dir: "forward" | "backward") =>
    editor.edit("Arrange", (doc) => { reorder(doc.slides[editor.current.value], [id], dir); });
  const lock = (id: string, on: boolean) =>
    editor.edit(on ? "Lock" : "Unlock", (doc) => {
      const s = doc.slides[editor.current.value];
      const b = blocksOf(s.items).find((x) => x.id === id);
      if (b) { setLocked(b, on); s.dirty = true; }
    });
  return (
    <div class="od-layers" aria-label="Layers">
      <p class="od-panel-note">Slide {editor.current.value + 1}, topmost first</p>
      {blocks.length === 0 && <p class="od-hint">This slide is empty. Add text, maths, code or an image from the palette on the left.</p>}
      {blocks.map((b) => (
        <div key={b.id} class={`od-layer${sel.includes(b.id) ? " on" : ""}`}
          onClick={(e) => (editor.selection.value = e.shiftKey ? [...sel, b.id] : [b.id])}>
          <span class="od-layer-icon"><Icon name={ICON[b.type] ?? "shape"} size={16} /></span>
          <span class="od-layer-name" title={summary(b)}>{summary(b)}</span>
          <button class={isLocked(b) ? "on" : ""} title={isLocked(b) ? "Locked: click to unlock (Ctrl+L)" : "Lock in place (Ctrl+L)"}
            aria-label={isLocked(b) ? "Unlock" : "Lock"} aria-pressed={isLocked(b)}
            onClick={(e) => { e.stopPropagation(); lock(b.id, !isLocked(b)); }}><Icon name={isLocked(b) ? "lock" : "unlock"} size={14} /></button>
          <button title="Bring forward" aria-label="Bring forward" onClick={(e) => { e.stopPropagation(); move(b.id, "forward"); }}><Icon name="up" size={14} /></button>
          <button title="Send backward" aria-label="Send backward" onClick={(e) => { e.stopPropagation(); move(b.id, "backward"); }}><Icon name="down" size={14} /></button>
        </div>
      ))}
    </div>
  );
}
