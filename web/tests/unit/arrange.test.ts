// Centre, align and distribute (src/editor/arrange.ts).
import { describe, expect, it } from "vitest";
import { alignTo, centreOnSlide, distribute } from "../../src/editor/arrange";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
const slide = { width: 1024, height: 576 };

describe("arrange", () => {
  it("centres one block on the slide", () => {
    expect(centreOnSlide({ a: box(0, 0, 100, 50) }, slide, "both")).toEqual({ a: [462, 263] });
    expect(centreOnSlide({ a: box(0, 0, 100, 50) }, slide, "x")).toEqual({ a: [462, 0] });
  });

  it("centres a selection as a whole: blocks keep their places relative to each other", () => {
    const m = centreOnSlide({ a: box(0, 0, 100, 100), b: box(200, 100, 100, 100) }, slide, "both");
    expect(m.a).toEqual(m.b);
    expect(m.a).toEqual([362, 188]);
  });

  it("aligns left edges and vertical centres to the selection's box", () => {
    const boxes = { a: box(10, 0, 50, 20), b: box(40, 100, 80, 60) };
    expect(alignTo(boxes, "left")).toEqual({ a: [0, 0], b: [-30, 0] });
    expect(alignTo(boxes, "vcentre")).toEqual({ a: [0, 70], b: [0, -50] });
  });

  it("distributes with equal gaps, first and last fixed", () => {
    const m = distribute({ a: box(0, 0, 10, 10), b: box(15, 0, 20, 10), c: box(90, 0, 10, 10) }, "x");
    // span 100, widths 40: gaps of 30, so b starts at 40
    expect(m).toEqual({ a: [0, 0], b: [25, 0], c: [0, 0] });
  });
});
