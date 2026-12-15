// Typing in a code block, in place: a transparent textarea lies exactly over the highlighted lines
// (both inside the same scaled slide), which are highlighted again as you type. The textarea
// brings native undo and plain-text paste. Tab / Shift+Tab indent the selected lines by four
// spaces, Enter keeps the indentation. What is typed is written into the document after a pause,
// at each save and when editing ends (one undo step per session).
import { useEffect, useRef, useState } from "preact/hooks";
import { findBlock } from "../model/ops";
import { codeSpec, guessLanguage, setCode } from "../model/code";
import { parseLines, renderCodeLines } from "../render/code";
import type { Editor } from "./store";

interface Session { id: string; slide: number; el: HTMLElement; ta: HTMLTextAreaElement; written: string; key: string; timer?: number; fresh: boolean; language: string }

let sessions = 0;
const INDENT = "    ";

/** Replace the textarea's selection through the editing command, so that native undo keeps it. */
function replace(ta: HTMLTextAreaElement, text: string, selectAll = false) {
  const start = ta.selectionStart;
  document.execCommand("insertText", false, text);
  if (selectAll) ta.setSelectionRange(start, start + text.length);
}

/** Indent (or outdent) the lines touched by the selection; a caret alone indents at the caret. */
function indent(ta: HTMLTextAreaElement, out: boolean) {
  const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
  if (!out && a === b) { replace(ta, INDENT); return; }
  const from = v.lastIndexOf("\n", a - 1) + 1;
  const to = b > a && v[b - 1] === "\n" ? b - 1 : (v.indexOf("\n", b) === -1 ? v.length : v.indexOf("\n", b));
  const lines = v.slice(from, to).split("\n");
  const next = lines.map((l) => (out ? l.replace(/^ {1,4}|^\t/, "") : INDENT + l)).join("\n");
  ta.setSelectionRange(from, to);
  replace(ta, next, true);
}

/** Enter: a new line at the indentation of this one (one step deeper after a ':' or an opening bracket). */
function newline(ta: HTMLTextAreaElement) {
  const v = ta.value, a = ta.selectionStart;
  const line = v.slice(v.lastIndexOf("\n", a - 1) + 1, a);
  const lead = /^[ \t]*/.exec(line)![0];
  replace(ta, "\n" + lead + (/[:{([]\s*$/.test(line) ? INDENT : ""));
}

export function useCodeEditing(editor: Editor) {
  const [editing, setEditing] = useState<string | null>(null);
  const session = useRef<Session | null>(null);

  const write = (s: Session) => {
    clearTimeout(s.timer);
    const code = s.ta.value;
    if (code === s.written) return;
    s.written = code;
    editor.edit("Edit code", (doc) => {
      const sl = doc.slides[s.slide];
      const b = sl && findBlock(sl, s.id);
      if (b) { setCode(b, { code }); sl.dirty = true; }
    }, s.key);
  };

  const commit = () => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    write(s);
    // a new block's first code sets its language (the panel can change it)
    const guess = s.fresh && s.ta.value.trim() ? guessLanguage(s.ta.value) : "plaintext";
    if (guess !== "plaintext" && guess !== s.language) {
      editor.edit("Code language", (doc) => {
        const sl = doc.slides[s.slide];
        const b = sl && findBlock(sl, s.id);
        if (b) { setCode(b, { language: guess }); sl.dirty = true; }
      }, s.key);
    }
    s.ta.remove();
    s.el.classList.remove("od-code-editing");
    setEditing(null);
  };

  const sync = () => { if (session.current) write(session.current); };

  /** Open code block `id` (its rendered content element `el`) for typing, the caret at the end. */
  const start = (id: string, el: HTMLElement) => {
    const b = findBlock(editor.slide, id);
    const pre = el.querySelector<HTMLElement>(":scope > pre"), view = pre?.querySelector<HTMLElement>(".od-code-view");
    if (!b || b.type !== "code" || !pre || !view) return;
    commit();
    const spec = codeSpec(b);
    const marks = parseLines(spec.highlight);
    const ta = document.createElement("textarea");
    ta.className = "od-code-input";
    ta.value = spec.code;
    ta.spellcheck = false;
    ta.setAttribute("aria-label", "Code");
    ta.setAttribute("autocapitalize", "off");
    pre.appendChild(ta);
    // caret and selection in the code's own colour (Bare takes the slide's or a chosen one)
    const ink = getComputedStyle(pre).color;
    ta.style.caretColor = ink;
    if (spec.theme === "bare") ta.style.setProperty("--code-select", `color-mix(in srgb, ${ink} 28%, transparent)`);
    // lie exactly over the text column of the lines, whatever the gutter's width
    const fit = () => {
      const first = view.querySelector<HTMLElement>(".od-code-text");
      const line = view.querySelector<HTMLElement>(".od-code-line");
      if (!first || !line) return;
      const right = parseFloat(getComputedStyle(line).paddingRight);
      ta.style.left = `${first.offsetLeft}px`;
      ta.style.top = `${line.offsetTop}px`;
      ta.style.width = `${pre.clientWidth - first.offsetLeft - right}px`;
      ta.style.height = `${view.offsetHeight - (line.offsetTop - view.offsetTop) * 2}px`;
    };
    const s: Session = { id, slide: editor.current.value, el, ta, written: spec.code, key: `code:${id}:${++sessions}`,
      fresh: !spec.code.trim(), language: spec.language };
    ta.addEventListener("input", () => {
      renderCodeLines(view, ta.value, spec.language, marks);
      fit();
      clearTimeout(s.timer);
      s.timer = window.setTimeout(() => write(s), 1500);
    });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Tab") { e.preventDefault(); indent(ta, e.shiftKey); }
      else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); newline(ta); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); commit(); }
    });
    session.current = s;
    el.classList.add("od-code-editing");
    fit();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    setEditing(id);
  };

  /** The element of the block being typed in (to let clicks inside it reach the textarea). */
  const element = () => session.current?.el ?? null;

  useEffect(() => () => { session.current = null; setEditing(null); }, [editor.current.value]);
  return { editing, start, commit, sync, element };
}
