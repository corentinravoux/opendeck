// Code blocks: <pre><code class="language-x">raw code</code></pre> in the deck; highlighting,
// line numbers, highlighted lines and the frame are live DOM added here (editor, viewer and
// PDF alike), so the saved file keeps the raw code only.
//
//   .sl-block-content  data-code-theme="paper|ink|bare"  data-code-frame="[file name]"  data-code-wrap="true"
//     <pre style="font-size: 20px;"><code class="language-python" data-line-numbers data-highlight="3-5, 8">…</code></pre>
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import diff from "highlight.js/lib/languages/diff";
import fortran from "highlight.js/lib/languages/fortran";
import ini from "highlight.js/lib/languages/ini";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import julia from "highlight.js/lib/languages/julia";
import latex from "highlight.js/lib/languages/latex";
import plaintext from "highlight.js/lib/languages/plaintext";
import python from "highlight.js/lib/languages/python";
import r from "highlight.js/lib/languages/r";
import yaml from "highlight.js/lib/languages/yaml";

/** Languages offered, as [highlight.js id, label]. */
export const LANGUAGES: [string, string][] = [
  ["python", "Python"], ["bash", "Shell"], ["c", "C"], ["cpp", "C++"], ["fortran", "Fortran"], ["julia", "Julia"],
  ["r", "R"], ["javascript", "JavaScript"], ["json", "JSON"], ["yaml", "YAML"], ["ini", "TOML / INI"],
  ["latex", "LaTeX"], ["diff", "Diff"], ["plaintext", "Plain text"],
];
const MODULES = { python, bash, c, cpp, fortran, julia, r, javascript, json, yaml, ini, latex, diff, plaintext };
for (const [id, mod] of Object.entries(MODULES)) hljs.registerLanguage(id, mod);

export const languageLabel = (id: string) => LANGUAGES.find(([k]) => k === id)?.[1] ?? id;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Highlighted HTML of `code`, one string per line: a span crossing a line break (a long string
 *  or comment) is closed at the end of the line and reopened on the next. */
export function highlightLines(code: string, language: string): string[] {
  const html = hljs.getLanguage(language) ? hljs.highlight(code, { language, ignoreIllegals: true }).value : esc(code);
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const lines: string[] = [""];
  const open: string[] = []; // class lists of the spans open at the current point
  const openTags = () => open.map((cls) => `<span class="${cls}">`).join("");
  const closeTags = () => "</span>".repeat(open.length);
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const parts = (node.textContent ?? "").split("\n");
      parts.forEach((part, i) => {
        if (i) { lines[lines.length - 1] += closeTags(); lines.push(openTags()); }
        lines[lines.length - 1] += esc(part);
      });
      return;
    }
    if (node instanceof HTMLElement && node.tagName === "SPAN") {
      const cls = node.className;
      lines[lines.length - 1] += `<span class="${cls}">`;
      open.push(cls);
      node.childNodes.forEach(walk);
      open.pop();
      lines[lines.length - 1] += "</span>";
      return;
    }
    node.childNodes.forEach(walk);
  };
  tpl.content.childNodes.forEach(walk);
  return lines;
}

/** "3-5, 8" -> {3, 4, 5, 8} (1-based line numbers; anything else ignored). */
export function parseLines(spec: string): Set<number> {
  const out = new Set<number>();
  for (const part of spec.split(/[,;\s]+/)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b) && i - Math.min(a, b) < 10000; i++) out.add(i);
  }
  return out;
}

/** Fill the view of one code line list (also used live while the code is being edited). */
export function renderCodeLines(view: HTMLElement, code: string, language: string, marks: Set<number>): void {
  const lines = highlightLines(code, language);
  const raw = code.split("\n");
  // one gutter width for the whole block (lines 1–9 and 10+ start at the same column)
  view.style.setProperty("--gutter", `${String(lines.length).length}ch`);
  view.classList.toggle("dense", lines.length >= 20);
  view.innerHTML = lines.map((h, i) => {
    const state = marks.size ? (marks.has(i + 1) ? " on" : " off") : "";
    const lead = (/^[ \t]*/.exec(raw[i] ?? "")?.[0] ?? "").replace(/\t/g, "    ").length;
    // an empty line keeps its height with a zero-width space
    return `<span class="od-code-line${state}"><span class="od-code-n" aria-hidden="true">${i + 1}</span>`
      + `<span class="od-code-text" style="--hang: ${lead + 2}ch">${h || "\u200b"}</span></span>`;
  }).join("");
}

/** Hydrate a code block's content element: the raw <code> stays, hidden; a view is added. */
export function hydrateCode(content: HTMLElement): void {
  const pre = content.querySelector<HTMLElement>(":scope > pre");
  const code = pre?.querySelector<HTMLElement>(":scope > code");
  if (!pre || !code || pre.querySelector(".od-code-view")) return;
  const language = /language-([\w+-]+)/.exec(code.className)?.[1] ?? "plaintext";
  code.hidden = true;
  const frame = content.getAttribute("data-code-frame");
  if (frame !== null) {
    const head = document.createElement("span");
    head.className = "od-code-frame";
    head.textContent = frame || languageLabel(language);
    pre.insertBefore(head, code);
  }
  const view = document.createElement("span");
  view.className = `od-code-view${code.hasAttribute("data-line-numbers") ? " numbered" : ""}${(code.textContent ?? "").trim() ? "" : " empty"}`;
  renderCodeLines(view, code.textContent ?? "", language, parseLines(code.getAttribute("data-highlight") ?? ""));
  pre.appendChild(view);
}
