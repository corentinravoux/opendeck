// Layers tab (Ctrl+O): the blocks of the current slide, topmost first.
import { blocksOf, isLocked, reorder, setLocked, zIndex } from "../model/ops";
import type { Block } from "../model/types";
import type { Editor } from "./store";
import { Icon, type IconName } from "../app/icons";
import { SHAPES } from "../render/shape";

const ICON: Record<string, IconName> = { text: "text", code: "code", math: "sigma", image: "image", video: "video", shape: "shape", line: "line", drawing: "pen", group: "group" };

/** A name for a block that says what it is: its text, its TeX, its file, its kind. */
function summary(b: Block): string {
  const tpl = document.createElement("template");
  tpl.innerHTML = b.inner;
  const file = (sel: string) => (tpl.content.querySelector(sel)?.getAttribute("src") ?? "").split("/").pop() ?? "";
  const attr = (k: string) => b.content.attrs.find(([a]) => a === k)?.[1] ?? "";
  if (b.type === "text") return tpl.content.textContent?.trim().slice(0, 60) || "Empty text";
  if (b.type === "math") return tpl.content.querySelector(".math-input")?.textContent?.trim().slice(0, 60) || "Maths";
  if (b.type === "code") return `Code · ${(tpl.content.querySelector("code")?.textContent ?? "").trim().split("\n")[0].slice(0, 50) || "empty"}`;
  if (b.type === "image") return `Image · ${file("img") || "picture"}`;
  if (b.type === "video") return `Video · ${file("video") || "clip"}`;
  if (b.type === "shape") return SHAPES.find(([k]) => k === attr("data-shape-type"))?.[1] ?? "Shape";
  if (b.type === "line") return attr("data-line-end-type") !== "none" || attr("data-line-start-type") !== "none" ? "Arrow" : "Line";
  if (b.type === "drawing") return "Drawing";
  if (b.type === "group") return `Group of ${(b.children ?? []).filter((i) => i.kind === "block").length}`;
  return b.outer.attrs.find(([k]) => k === "data-name")?.[1] ?? b.type;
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
      <p class="look-muted">Slide {editor.current.value + 1}, topmost first</p>
      {blocks.length === 0 && <p>This slide is empty. Add text, maths, code or an image from the left.</p>}
      {blocks.map((b) => (
        <div key={b.id} class={`od-layer${sel.includes(b.id) ? " on" : ""}`} role="button" tabIndex={0} aria-pressed={sel.includes(b.id)}
          onClick={(e) => (editor.selection.value = e.shiftKey ? [...sel, b.id] : [b.id])}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
            e.preventDefault();
            editor.selection.value = e.shiftKey ? [...sel, b.id] : [b.id];
          }}>
          <span class="od-layer-icon"><Icon name={ICON[b.type] ?? "shape"} size={18} /></span>
          <span class="od-layer-name" title={summary(b)}>{summary(b)}</span>
          <button class={`look-tool${isLocked(b) ? " locked" : ""}`} title={isLocked(b) ? "Locked: click to unlock (Ctrl+L)" : "Lock in place (Ctrl+L)"}
            aria-label={isLocked(b) ? "Unlock" : "Lock"} aria-pressed={isLocked(b)}
            onClick={(e) => { e.stopPropagation(); lock(b.id, !isLocked(b)); }}><Icon name={isLocked(b) ? "lock" : "unlock"} size={16} /></button>
          <button class="look-tool" title="Bring forward" aria-label="Bring forward" onClick={(e) => { e.stopPropagation(); move(b.id, "forward"); }}><Icon name="up" size={16} /></button>
          <button class="look-tool" title="Send backward" aria-label="Send backward" onClick={(e) => { e.stopPropagation(); move(b.id, "backward"); }}><Icon name="down" size={16} /></button>
        </div>
      ))}
    </div>
  );
}
