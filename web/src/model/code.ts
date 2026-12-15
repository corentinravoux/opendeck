// Code blocks in the model: settings read from and written to the block's HTML (see render/code.ts
// for the format). The raw code is the text of <code>; nothing rendered is ever saved.
import { getAttr, setAttr, setStyle } from "./style";
import type { Block } from "./types";

export type CodeTheme = "paper" | "ink" | "bare";

export interface CodeSpec {
  code: string;
  language: string;
  theme: CodeTheme;
  /** null: no frame; "": a frame showing the language; else the file name shown */
  frame: string | null;
  numbers: boolean;
  /** lines to highlight, as typed: "3-5, 8" */
  highlight: string;
  wrap: boolean;
  /** text size in slide px */
  size: number;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s: string) => esc(s).replace(/"/g, "&quot;");

export function codeSpec(b: Block): CodeSpec {
  const tpl = document.createElement("template");
  tpl.innerHTML = b.inner;
  const pre = tpl.content.querySelector("pre");
  const code = pre?.querySelector("code");
  const theme = getAttr(b.content, "data-code-theme");
  return {
    code: code?.textContent ?? "",
    language: /language-([\w+-]+)/.exec(code?.className ?? "")?.[1] ?? "plaintext",
    theme: theme === "ink" || theme === "bare" ? theme : "paper",
    frame: getAttr(b.content, "data-code-frame"),
    numbers: !!code?.hasAttribute("data-line-numbers"),
    highlight: code?.getAttribute("data-highlight") ?? "",
    wrap: getAttr(b.content, "data-code-wrap") === "true",
    size: parseFloat(pre?.style.fontSize ?? "") || 20,
  };
}

export function setCode(b: Block, patch: Partial<CodeSpec>): void {
  const s = { ...codeSpec(b), ...patch };
  const attrs = [`class="language-${s.language}"`];
  if (s.numbers) attrs.push("data-line-numbers");
  if (s.highlight.trim()) attrs.push(`data-highlight="${escAttr(s.highlight.trim())}"`);
  b.inner = `<pre style="font-size: ${Math.round(s.size * 10) / 10}px;"><code ${attrs.join(" ")}>${esc(s.code)}</code></pre>`;
  setAttr(b.content, "data-code-theme", s.theme);
  setAttr(b.content, "data-code-frame", s.frame);
  setAttr(b.content, "data-code-wrap", s.wrap ? "true" : null);
}

/** A first guess at the language of a snippet (the panel changes it). */
export function guessLanguage(code: string): string {
  if (/^\s*(import \w|from \w+ import|def \w+\(|class \w+[(:]|print\()/m.test(code)) return "python";
  if (/^\s*(\$ |git |pip |cd |ls |export |mkdir |conda |srun |sbatch |module |python3? )/m.test(code)) return "bash";
  if (/^\s*#include\b/m.test(code)) return "cpp";
  if (/^\s*\\(documentclass|begin|usepackage)/m.test(code)) return "latex";
  return "plaintext";
}

/** A text box whose only content is code typed as <pre> (as in decks from slides.com): its code
 *  and text size, or null. */
export function preCode(b: Block): { code: string; size: number } | null {
  if (b.type !== "text") return null;
  const tpl = document.createElement("template");
  tpl.innerHTML = b.inner;
  const kids = [...tpl.content.childNodes].filter((n) => n.nodeType !== Node.TEXT_NODE || n.textContent?.trim());
  if (!kids.length || !kids.every((n) => n instanceof HTMLElement && n.tagName === "PRE")) return null;
  const code = kids.map((n) => (n as HTMLElement).innerText ?? n.textContent ?? "").join("\n");
  const em = parseFloat(/font-size:\s*([\d.]+)em/.exec(b.inner)?.[1] ?? "1");
  const pct = parseFloat(/font-size:\s*([\d.]+)%/.exec(b.content.attrs.find(([k]) => k === "style")?.[1] ?? "")?.[1] ?? "100");
  return { code: code.replace(/\n+$/, ""), size: Math.round(30 * em * (pct / 100)) };
}

/** Turn a <pre>-only text box into a code block in place (same id, position and width). */
export function convertToCode(b: Block): boolean {
  const pc = preCode(b);
  if (!pc) return false;
  b.type = "code";
  setAttr(b.outer, "data-block-type", "code");
  setStyle(b.outer, "height", "auto");
  b.content.attrs = b.content.attrs.filter(([k]) => !k.startsWith("data-placeholder"));
  setStyle(b.content, "font-size", null);
  setStyle(b.content, "line-height", null);
  setAttr(b.content, "data-has-line-height", null);
  const cls = getAttr(b.content, "class") ?? "sl-block-content";
  if (!cls.includes("notranslate")) setAttr(b.content, "class", `${cls} notranslate`);
  b.inner = "<pre><code></code></pre>";
  setCode(b, { code: pc.code, language: guessLanguage(pc.code), size: Math.max(8, pc.size), theme: "paper", wrap: true });
  return true;
}
