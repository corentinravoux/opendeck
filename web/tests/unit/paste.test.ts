// Paste and copy inside a text block being edited (src/editor/paste.ts).
import { describe, expect, it } from "vitest";
import { copyHtml, linesFromHtml, linesFromText, pasteInto, tidyHtml, type Line } from "../../src/editor/paste";

const html = (l: Line) => { const d = document.createElement("div"); d.append(...l.nodes.map((n) => n.cloneNode(true))); return d.innerHTML; };

function block(inner: string): HTMLElement {
  const el = document.createElement("div");
  el.innerHTML = inner;
  document.body.replaceChildren(el);
  return el;
}

/** A caret `at` characters into the first text node containing `text`. */
function caretIn(root: HTMLElement, text: string, at: number): Range {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.textContent!.includes(text)) {
      const r = document.createRange();
      r.setStart(n, n.textContent!.indexOf(text) + at);
      r.collapse(true);
      return r;
    }
  }
  throw new Error(text);
}

describe("reading pasted HTML", () => {
  it("Google Docs: the normal-weight <b> wrapper is not bold; spans give emphasis; styles go", () => {
    const { lines, own } = linesFromHtml('<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b">'
      + '<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;font-weight:400;">Plain </span>'
      + '<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;font-weight:700;">bold</span></p><br>'
      + '<p dir="ltr" style="line-height:1.38;"><span style="font-size:11pt;font-style:italic;">ital</span></p></b>');
    expect(own).toBe(false);
    expect(lines.map((l) => [l.kind, html(l)])).toEqual([["p", "Plain <strong>bold</strong>"], ["p", "<br>"], ["p", "<em>ital</em>"]]);
  });

  it("Word: MsoNormal paragraphs and <o:p> leave plain text", () => {
    const { lines } = linesFromHtml("<html><body><!--StartFragment--><p class=MsoNormal style='margin:0cm'><span style='mso-ansi-language:EN-GB'>Word line<o:p></o:p></span></p><!--EndFragment--></body></html>");
    expect(lines.map(html)).toEqual(["Word line"]);
  });

  it("a web page: lists with their depth, paragraphs without their styles, links kept", () => {
    const { lines } = linesFromHtml('<ul style="margin:12px"><li style="color:red">one</li><li>two<ul><li>deep</li></ul></li></ul>'
      + '<p style="line-height:1.6;font-size:14px;margin:0 0 12px">after <a href="https://example.org" style="color:blue">link</a></p>');
    expect(lines.map((l) => [l.kind, l.level ?? 0, html(l)])).toEqual([
      ["li", 1, "one"], ["li", 1, "two"], ["li", 2, "deep"], ["p", 0, 'after <a href="https://example.org">link</a>']]);
  });

  it("a copy made inside opendeck keeps its own styles", () => {
    const { lines, own } = linesFromHtml('<div data-opendeck-text=""><span style="font-size:0.7em">sm <b>x</b></span></div>');
    expect(own).toBe(true);
    expect(lines.map(html)).toEqual(['<span style="font-size:0.7em">sm <b>x</b></span>']);
  });

  it("plain text: one paragraph per line", () => {
    expect(linesFromText("a\r\nb\n").map(html)).toEqual(["a", "b"]);
  });
});

describe("pasting into a block", () => {
  const small = '<p><span style="font-size:0.7em"><span style="color:#00f">small text</span></span></p>';
  const lines = (...t: string[]) => linesFromText(t.join("\n"));

  it("pasted lines take the size and colour around the caret, and split its paragraph", () => {
    const root = block(small);
    const res = pasteInto(root, caretIn(root, "small", 5), lines("A", "B"), false);
    const w = (t: string) => `<span style="font-size:0.7em"><span style="color:#00f">${t}</span></span>`;
    expect(res.html).toBe(`<p>${w("small")}${w("A")}</p><p>${w("B")}${w(" text")}</p>`);
    expect(res.caret).toBe("smallAB".length);
  });

  it("into a list item: one new item per further line", () => {
    const root = block('<ul><li><span style="font-size:0.7em">item</span></li></ul>');
    const res = pasteInto(root, caretIn(root, "item", 4), lines("A", "B"), false);
    const w = (t: string) => `<span style="font-size:0.7em">${t}</span>`;
    expect(res.html).toBe(`<ul><li>${w("item")}${w("A")}</li><li>${w("B")}</li></ul>`);
  });

  it("a pasted list after a paragraph becomes a list, nested items inside their parent item", () => {
    const root = block("<p>x</p>");
    const pasted = linesFromHtml("<p>intro</p><ul><li>one<ul><li>deep</li></ul></li><li>two</li></ul>").lines;
    const res = pasteInto(root, caretIn(root, "x", 1), pasted, false);
    expect(res.html).toBe("<p>xintro</p><ul><li>one<ul><li>deep</li></ul></li><li>two</li></ul>");
  });

  it("a selection is replaced, across paragraphs too", () => {
    const root = block("<p>first line</p><p>second line</p>");
    const r = document.createRange();
    r.setStart(caretIn(root, "first", 5).startContainer, 5);
    r.setEnd(caretIn(root, "second", 6).startContainer, 6);
    const res = pasteInto(root, r, lines("X"), false);
    expect(res.html).toBe("<p>firstX line</p>");
  });

  it("an own copy keeps its styles and is not wrapped again", () => {
    const root = block(small);
    const own = linesFromHtml('<div data-opendeck-text=""><span style="font-size:0.7em">sm</span></div>').lines;
    const res = pasteInto(root, caretIn(root, "text", 4), own, true);
    expect(res.html).toBe('<p><span style="font-size:0.7em"><span style="color:#00f">small text</span></span><span style="font-size:0.7em">sm</span></p>');
  });
});

describe("copying out of a block", () => {
  it("a selection inside one paragraph keeps the styles it sits in", () => {
    const root = block('<p><span style="font-size:0.7em">small text</span></p>');
    const r = caretIn(root, "small", 1);
    r.setEnd(r.startContainer, 5);
    expect(copyHtml(root, r)).toBe('<div data-opendeck-text=""><span style="font-size:0.7em">mall</span></div>');
  });
});

describe("clean up formatting", () => {
  it("typed <div> lines become paragraphs; pasted styles go, opendeck's stay", () => {
    expect(tidyHtml('<div style="scrollbar-color: red; text-align: left;">typed</div>'
      + '<p style="margin: 12px; font-size: 14px; color: #333; line-height: 1.5;">x <span style="font-size: 0.7em; font-family: Arial;">y</span></p>'))
      .toBe('<p style="text-align: left;">typed</p><p style="color: #333; line-height: 1.5;">x <span style="font-size: 0.7em;">y</span></p>');
  });

  it("a styled wrapper <div> around a list stays", () => {
    const s = '<div style="line-height: 1;"><ul><li>a</li></ul></div>';
    expect(tidyHtml(s)).toBe(s);
  });
});

describe("pasting into an empty paragraph", () => {
  it("drops the <br> that held it open", () => {
    const root = block("<p>a</p><p><br></p>");
    const r = document.createRange();
    r.setStart(root.children[1], 0);
    r.collapse(true);
    expect(pasteInto(root, r, linesFromText("x"), false).html).toBe("<p>a</p><p>x</p>");
  });
});
