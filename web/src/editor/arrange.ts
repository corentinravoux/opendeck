// Centre, align and distribute blocks, from their measured boxes (a text box's height is only
// known once rendered; a rotated block turns about its centre, so its frame's centre is the
// centre of what is seen). Pure geometry: each function returns the move of every block.
import type { Box } from "./snap";

export type Moves = Record<string, [number, number]>;
export type Edge = "left" | "hcentre" | "right" | "top" | "vcentre" | "bottom";

export function union(boxes: Box[]): Box {
  const l = Math.min(...boxes.map((b) => b.left)), t = Math.min(...boxes.map((b) => b.top));
  const r = Math.max(...boxes.map((b) => b.left + b.width)), btm = Math.max(...boxes.map((b) => b.top + b.height));
  return { left: l, top: t, width: r - l, height: btm - t };
}

/** Centre the selection on the slide as a whole (blocks keep their places relative to each other). */
export function centreOnSlide(boxes: Record<string, Box>, slide: { width: number; height: number }, axis: "x" | "y" | "both"): Moves {
  const u = union(Object.values(boxes));
  const dx = axis === "y" ? 0 : slide.width / 2 - (u.left + u.width / 2);
  const dy = axis === "x" ? 0 : slide.height / 2 - (u.top + u.height / 2);
  return Object.fromEntries(Object.keys(boxes).map((id) => [id, [dx, dy]]));
}

const pos = (b: Box, edge: Edge) => ({
  left: b.left, hcentre: b.left + b.width / 2, right: b.left + b.width,
  top: b.top, vcentre: b.top + b.height / 2, bottom: b.top + b.height,
})[edge];

/** Line up the blocks' edges or centres with those of the selection's bounding box. */
export function alignTo(boxes: Record<string, Box>, edge: Edge): Moves {
  const target = pos(union(Object.values(boxes)), edge);
  const horizontal = edge === "left" || edge === "hcentre" || edge === "right";
  return Object.fromEntries(Object.entries(boxes).map(([id, b]) => {
    const d = target - pos(b, edge);
    return [id, horizontal ? [d, 0] : [0, d]];
  }));
}

/** Equal gaps between the blocks along an axis; the first and the last stay where they are. */
export function distribute(boxes: Record<string, Box>, axis: "x" | "y"): Moves {
  const start = (b: Box) => (axis === "x" ? b.left : b.top), size = (b: Box) => (axis === "x" ? b.width : b.height);
  const order = Object.entries(boxes).sort((a, b) => start(a[1]) - start(b[1]));
  const out: Moves = Object.fromEntries(order.map(([id]) => [id, [0, 0]]));
  if (order.length < 3) return out;
  const first = order[0][1], last = order[order.length - 1][1];
  const gap = (start(last) + size(last) - start(first) - order.reduce((s, [, b]) => s + size(b), 0)) / (order.length - 1);
  let at = start(first);
  for (const [id, b] of order) {
    const d = at - start(b);
    out[id] = axis === "x" ? [d, 0] : [0, d];
    at += size(b) + gap;
  }
  return out;
}
