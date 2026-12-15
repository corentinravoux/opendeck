// Copy and paste the style of a block onto others (Ctrl+Alt+C / Ctrl+Alt+V). A text box's style
// is its box-level look (font, colour, alignment, line and paragraph spacing, background, size
// scale); a shape's its fill, border and corners; a line's its colour, width, dash and ends.
// Opacity goes across types; the rest only onto blocks of the same type.
import { contentScale, lineEnds, lineSpec, opacity, setContentScale, setLine, setOpacity, setShape, shapeSpec } from "../model/ops";
import { blockElement, boxOwn, readBox, setBoxStyle, type BoxProp } from "../model/textstyle";
import type { Block } from "../model/types";

export interface StyleClip {
  type: string;
  opacity: number;
  text?: { props: [BoxProp, string | null][]; scale: number };
  shape?: { fill: string; stroke: string | null; strokeWidth: number; radius: number };
  line?: { color: string; width: number; style: string | null; start: string; end: string };
}

export function copyStyle(b: Block): StyleClip {
  const clip: StyleClip = { type: b.type, opacity: opacity(b) };
  if (b.type === "text") {
    const el = blockElement(b);
    const props: [BoxProp, string | null][] = [];
    for (const p of ["font-family", "color", "text-align", "line-height"] as BoxProp[]) {
      const v = readBox(el, p);
      if (!v.mixed) props.push([p, v.value]); // a mixed property is not copied
    }
    props.push(["background-color", boxOwn(b, "background-color")], ["para", boxOwn(b, "para")]);
    clip.text = { props, scale: contentScale(b) };
  } else if (b.type === "shape") {
    const s = shapeSpec(b);
    clip.shape = { fill: s.fill, stroke: s.stroke, strokeWidth: s.strokeWidth, radius: s.radius };
  } else if (b.type === "line") {
    const l = lineSpec(b);
    clip.line = { color: l.color, width: l.width, style: l.style, start: l.start, end: l.end };
  }
  return clip;
}

/** Whether pasting `clip` onto `b` changes more than its opacity. */
export const sameKind = (b: Block, clip: StyleClip) => b.type === clip.type && b.type !== "group";

export function pasteStyle(b: Block, clip: StyleClip): void {
  if (b.type !== "group") setOpacity(b, clip.opacity);
  if (!sameKind(b, clip)) return;
  if (clip.text) {
    for (const [p, v] of clip.text.props) setBoxStyle(b, p, v);
    setContentScale(b, clip.text.scale);
  } else if (clip.shape) {
    setShape(b, clip.shape);
  } else if (clip.line) {
    const e = lineEnds(b);
    setLine(b, e.p1, e.p2, clip.line);
  }
}
