// Box-level text properties (src/model/textstyle.ts), on markup found in real decks.
import { describe, expect, it } from "vitest";
import { blockElement, readBox, setBoxStyle, setBoxStyleLive } from "../../src/model/textstyle";
import type { Block } from "../../src/model/types";

const text = (inner: string, style = "z-index: 12;"): Block => ({
  id: "b", type: "text", wrapper: null, children: null, extras: "", inner,
  outer: { tag: "div", attrs: [["class", "sl-block"], ["data-block-type", "text"]] },
  content: { tag: "div", attrs: [["class", "sl-block-content"], ["style", style]] },
});
const style = (b: Block) => b.content.attrs.find(([k]) => k === "style")?.[1];

describe("reading the box", () => {
  it("alignment set on every paragraph (slides.com) reads as the box's", () => {
    const b = text('<p style="text-align:left">a</p><p style="text-align: left;">b</p>');
    expect(readBox(blockElement(b), "text-align")).toEqual({ value: "left", mixed: false });
  });

  it("paragraphs that differ are mixed", () => {
    const b = text('<p style="text-align:left">a</p><p>b</p>', "text-align: center;");
    expect(readBox(blockElement(b), "text-align")).toEqual({ value: null, mixed: true });
  });

  it("colour is read per run of text: one coloured word makes it mixed", () => {
    expect(readBox(blockElement(text('<p>a <span style="color:#f00">b</span></p>')), "color").mixed).toBe(true);
    expect(readBox(blockElement(text('<p><span style="color:#f00">a</span></p>')), "color")).toEqual({ value: "rgb(255, 0, 0)", mixed: false });
  });

  it("nothing set anywhere: the deck default", () => {
    expect(readBox(blockElement(text("<p>a</p>")), "line-height")).toEqual({ value: null, mixed: false });
  });
});

describe("setting the box", () => {
  it("alignment goes on the box and leaves the paragraphs", () => {
    const b = text('<p style="text-align:left">a</p><p style="text-align: left; color: red;">b</p>');
    setBoxStyle(b, "text-align", "center");
    expect(style(b)).toBe("z-index: 12; text-align: center;");
    expect(b.inner).toBe('<p>a</p><p style="color: red;">b</p>');
  });

  it("line spacing carries slides.com's data-has-line-height, removed with it", () => {
    const b = text('<p style="line-height: 2;">a</p>');
    setBoxStyle(b, "line-height", "1.5");
    expect(b.content.attrs).toContainEqual(["data-has-line-height", ""]);
    expect(b.inner).toBe("<p>a</p>");
    setBoxStyle(b, "line-height", null);
    expect(b.content.attrs.some(([k]) => k === "data-has-line-height")).toBe(false);
    expect(style(b)).toBe("z-index: 12;");
  });

  it("colour clears spans that only held a colour", () => {
    const b = text('<p><span style="color:#f00">a</span> <span style="color:#0f0; font-size:0.7em">b</span></p>');
    setBoxStyle(b, "color", "#000");
    expect(b.inner).toBe('<p>a <span style="font-size: 0.7em;">b</span></p>');
  });

  it("paragraph spacing: our attribute and custom property, nothing inside touched", () => {
    const b = text("<p>a</p>");
    setBoxStyle(b, "para", "0.5em");
    expect(style(b)).toBe("z-index: 12; --od-para: 0.5em;");
    expect(b.content.attrs).toContainEqual(["data-od-para", ""]);
    expect(b.inner).toBe("<p>a</p>");
  });

  it("the live element of a block being edited changes the same way", () => {
    const el = blockElement(text('<p style="text-align:left">a</p>'));
    setBoxStyleLive(el, "text-align", "right");
    expect(el.getAttribute("style")).toBe("z-index: 12; text-align: right;");
    expect(el.innerHTML).toBe("<p>a</p>");
  });
});
