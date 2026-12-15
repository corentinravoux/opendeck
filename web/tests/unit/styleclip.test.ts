// Copy / paste style between blocks (src/editor/styleclip.ts).
import { describe, expect, it } from "vitest";
import { copyStyle, pasteStyle } from "../../src/editor/styleclip";
import { isLocked, setLocked } from "../../src/model/ops";
import type { Block } from "../../src/model/types";

const text = (inner: string, style: string): Block => ({
  id: "t", type: "text", wrapper: null, children: null, extras: "", inner,
  outer: { tag: "div", attrs: [["class", "sl-block"], ["data-block-type", "text"], ["style", "left: 0px; top: 0px; width: 100px;"]] },
  content: { tag: "div", attrs: [["class", "sl-block-content"], ["style", style]] },
});
const style = (b: Block) => b.content.attrs.find(([k]) => k === "style")?.[1];

describe("style clipboard", () => {
  it("a text box's look goes onto another text box; its text and parts' sizes stay", () => {
    const from = text('<p style="text-align:left">a</p>', "z-index: 10; color: #ff0000; line-height: 1.5; font-size: 80%;");
    const to = text('<p style="text-align:right"><span style="font-size:0.7em">b</span></p>', "z-index: 11;");
    pasteStyle(to, copyStyle(from));
    expect(style(to)).toBe("z-index: 11; color: rgb(255, 0, 0); text-align: left; line-height: 1.5; font-size: 80%;");
    expect(to.inner).toBe('<p><span style="font-size:0.7em">b</span></p>');
  });

  it("onto another type only the opacity goes", () => {
    const from = text("<p>a</p>", "z-index: 10; color: #ff0000;");
    from.wrapper = { tag: "div", attrs: [["class", "sl-block-style"], ["style", "opacity: 0.5;"]] };
    const shape: Block = { ...text("", "z-index: 12;"), id: "s", type: "shape" };
    pasteStyle(shape, copyStyle(from));
    expect(shape.wrapper?.attrs.find(([k]) => k === "style")?.[1]).toContain("opacity: 0.5;");
    expect(style(shape)).toBe("z-index: 12;");
  });

  it("lock is a flag on the block, removed when unlocked", () => {
    const b = text("<p>a</p>", "");
    setLocked(b, true);
    expect(isLocked(b)).toBe(true);
    setLocked(b, false);
    expect(b.outer.attrs.some(([k]) => k === "data-od-locked")).toBe(false);
  });
});
