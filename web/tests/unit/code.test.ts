// Code blocks: model (src/model/code.ts) and rendering (src/render/code.ts).
import { describe, expect, it } from "vitest";
import { codeSpec, convertToCode, preCode, setCode } from "../../src/model/code";
import { codeBlock } from "../../src/model/factory";
import { highlightLines, hydrateCode, parseLines } from "../../src/render/code";
import type { Block, Slide } from "../../src/model/types";

const slide: Slide = { id: "s", attrs: [], items: [], source: "", dirty: false, before: "" };

describe("code rendering", () => {
  it("a string spanning lines is closed and reopened on each line", () => {
    const lines = highlightLines('s = """one\ntwo"""\nx = 1', "python");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/<span class="hljs-string">"""one<\/span>$/);
    expect(lines[1]).toMatch(/^<span class="hljs-string">two"""<\/span>/);
  });

  it("highlighted lines are parsed from '3-5, 8'", () => {
    expect([...parseLines("3-5, 8")]).toEqual([3, 4, 5, 8]);
    expect(parseLines("x, 0-").size).toBe(0);
  });

  it("hydration adds a view and keeps the raw code untouched", () => {
    const el = document.createElement("div");
    el.setAttribute("data-code-frame", "fit.py");
    el.innerHTML = '<pre style="font-size: 20px;"><code class="language-python" data-line-numbers data-highlight="2">a = 1\nb = 2</code></pre>';
    hydrateCode(el);
    expect(el.querySelector("code")!.textContent).toBe("a = 1\nb = 2");
    expect(el.querySelector(".od-code-frame")!.textContent).toBe("fit.py");
    expect([...el.querySelectorAll(".od-code-line")].map((l) => l.className)).toEqual(["od-code-line off", "od-code-line on"]);
    hydrateCode(el); // idempotent
    expect(el.querySelectorAll(".od-code-view")).toHaveLength(1);
  });
});

describe("code model", () => {
  it("settings go to the block's HTML and come back", () => {
    const b = codeBlock(slide, 10, 20, "bash", "pip install .");
    setCode(b, { theme: "ink", frame: "", numbers: true, highlight: "1", size: 18 });
    expect(codeSpec(b)).toEqual({ code: "pip install .", language: "bash", theme: "ink", frame: "", numbers: true, highlight: "1", wrap: true, size: 18 });
    expect(b.inner).toBe('<pre style="font-size: 18px;"><code class="language-bash" data-line-numbers data-highlight="1">pip install .</code></pre>');
  });

  it("a slides.com text box holding <pre> code converts in place, with its size and a guessed language", () => {
    const b: Block = {
      id: "t", type: "text", wrapper: null, children: null, extras: "",
      outer: { tag: "div", attrs: [["class", "sl-block"], ["data-block-type", "text"], ["style", "height: auto; width: 600px; left: 56px; top: 202px;"]] },
      content: { tag: "div", attrs: [["class", "sl-block-content"], ["data-placeholder-tag", "p"], ["style", "z-index: 15;"]] },
      inner: '<pre><span style="font-size: 0.5em;">git clone https://github.com/x/flip.git\ncd flip</span></pre><pre><span style="font-size: 0.5em;">pip install --no-deps .</span></pre>',
    };
    expect(preCode(b)?.size).toBe(15);
    expect(convertToCode(b)).toBe(true);
    expect(b.type).toBe("code");
    expect(codeSpec(b)).toMatchObject({ code: "git clone https://github.com/x/flip.git\ncd flip\npip install --no-deps .", language: "bash", size: 15 });
    expect(b.outer.attrs).toContainEqual(["data-block-type", "code"]);
  });
});
