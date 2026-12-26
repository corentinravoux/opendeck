// Settings of the selected block (the Design tab of the side panel), like the slides.com inspector.
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { attr, contentScale, findBlock, frame, groupBlocks, lineEnds, lineSpec, mathTex, rotation, setContentScale, setFrame,
  setLine, setMathTex, setRotation, setShape, setSlideAttr, shapeSpec, ungroupBlock,
  imageCrop, setImageCrop, opacity, setOpacity, setVideo, videoSpec } from "../model/ops";
import { SHAPES } from "../render/shape";
import { serializeDoc } from "../model/serialize";
import { getStyle, setAttr, setStyle } from "../model/style";
import type { Block } from "../model/types";
import { Icon, type IconName } from "../app/icons";
import { FONTS, deckColours } from "./fonts";
import { Palette } from "./Palette";
import { pickFile, upload } from "./media";
import type { Editor } from "./store";
import { act } from "./actions";
import { IconButton } from "../app/ui";
import { isLocked } from "../model/ops";
import { codeSpec, preCode, setCode, type CodeSpec } from "../model/code";
import { LANGUAGES } from "../render/code";
import { rememberCodeLanguage } from "./prefs";

/** A text field, applied on Enter or when leaving it. */
function TextField({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange: (v: string) => void }) {
  return (
    <label class="od-num"><span>{label}</span>
      <span class="od-input od-input-text">
        <input type="text" value={value} placeholder={placeholder} aria-label={label} spellcheck={false}
          onChange={(e) => onChange((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      </span>
    </label>
  );
}

function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="od-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
      <span class="od-switch" aria-hidden="true" />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  );
}
import { tidyHtml } from "./paste";
import { Combo } from "./Combo";
import { useScrub, type Range } from "./scrub";
import { blockElement, boxOwn, readBox, setBoxStyle, setBoxStyleLive, type BoxProp } from "../model/textstyle";

const fontKey = (s: string) => s.replace(/["']/g, "").replace(/\s+/g, "").toLowerCase();
/** rgb(…) as #rrggbb, for display; other values as they are. */
const hex = (c: string | null) => {
  const m = c && /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(c);
  return m ? "#" + m.slice(1).map((x) => (+x).toString(16).padStart(2, "0")).join("") : c;
};
const num = (v: string | null) => (v === null ? null : parseFloat(v));
const round = (v: number) => String(Math.round(v * 1000) / 1000);
const CROP: Range = { min: 0, max: 90 };

/** The block's HTML as the browser writes it back (to compare with a cleaned version). */
const reserialised = (html: string) => { const t = document.createElement("template"); t.innerHTML = html; return t.innerHTML; };

/** A number field: type a value, step it with the arrow keys, or drag it sideways when it has a
 *  `range`. `prefix` puts a short label inside the field (X, Y, W, H). */
function Num({ label, value, onChange, step = 1, unit, prefix = false, range }: {
  label: string; value: number | null; onChange: (v: number) => void; step?: number; unit?: string; prefix?: boolean;
  /** drag the field sideways over this range (see scrub.ts) */
  range?: Range;
}) {
  const scrub = useScrub(value, range, onChange);
  const field = (
    <span class={`od-input${scrub.cls}`} {...scrub.props}>
      {prefix && <b>{label}</b>}
      <input type="text" inputMode="decimal" value={value === null ? "" : String(Math.round(value * 10) / 10)} placeholder="auto"
        aria-label={label} spellcheck={false}
        onChange={(e) => { const v = parseFloat((e.target as HTMLInputElement).value.replace(",", ".")); if (!Number.isNaN(v)) onChange(v); }}
        onKeyDown={(e) => {
          // arrows step the value, as a number field would (Shift: ten steps)
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          const cur = parseFloat((e.target as HTMLInputElement).value.replace(",", ".")) || 0;
          onChange(Math.round((cur + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1)) * 10) / 10);
        }} />
      {unit && <i>{unit}</i>}
    </span>
  );
  return prefix ? <label class="od-num od-num-prefix">{field}</label> : <label class="od-num"><span>{label}</span>{field}</label>;
}

/** A colour field: a swatch and its value; opens the palette. */
function Colour({ label, value, deck, onPick, onClear, mixed = false }: {
  label: string; value: string | null; deck: string[]; onPick: (c: string) => void; onClear?: () => void; mixed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [open]);
  const pick = (c: string) => { onPick(c); setOpen(false); };
  return (
    <div class="od-num od-colour" ref={ref}>
      <span>{label}</span>
      <span class="od-colour-ctl">
        <button class="od-swatch-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span class={`od-chip${value ? "" : mixed ? " mixed" : " none"}`} style={value ? { background: value } : undefined} />
          <code>{mixed ? "Mixed" : value ?? "None"}</code>
        </button>
        {onClear && (value || mixed) && <button class="od-clear" aria-label={`No ${label.toLowerCase()}`} data-tip={`No ${label.toLowerCase()}`}
          onClick={onClear}><Icon name="close" size={12} /></button>}
      </span>
      {open && <Palette deck={deck} value={value} onPick={pick} />}
    </div>
  );
}

function Select({ label, value, options, onChange }: {
  label: string; value: string; options: [string, string][]; onChange: (v: string) => void;
}) {
  return (
    <label class="od-num"><span>{label}</span>
      <span class="od-select">
        <select value={value} aria-label={label} onChange={(e) => onChange((e.target as HTMLSelectElement).value)}>
          {options.map(([v, l]) => <option value={v}>{l}</option>)}
        </select>
        <Icon name="down" size={12} />
      </span>
    </label>
  );
}

function Segmented({ label, value, options, onChange }: {
  label: string; value: string; options: ([string, string] | [string, string, IconName])[]; onChange: (v: string) => void;
}) {
  return (
    <div class="od-num"><span>{label}</span>
      <span class="od-seg" role="radiogroup" aria-label={label}>
        {options.map(([v, l, icon]) => (
          <button role="radio" aria-checked={value === v} class={`${value === v ? "on" : ""}${icon ? " icon" : ""}`}
            aria-label={icon ? l : undefined} data-tip={icon ? l : undefined} onClick={() => onChange(v)}>
            {icon ? <Icon name={icon} size={15} /> : l}</button>
        ))}
      </span>
    </div>
  );
}

/** An image of a block chosen from disk (video poster, print still): its name, Choose, and clear. */
function ImageField({ label, value, deck, onPick, onError }: {
  label: string; value: string | null; deck: string; onPick: (src: string | null) => void; onError: (msg: string) => void;
}) {
  const choose = async () => {
    const file = await pickFile("image/*");
    if (!file) return;
    try { onPick((await upload(deck, file, file.name)).src); } catch (err) { onError(`${file.name}: ${(err as Error).message}`); }
  };
  return (
    <div class="od-num od-colour">
      <span>{label}</span>
      <span class="od-colour-ctl">
        <button class="od-swatch-btn" aria-label={`${label}: choose an image`} title={value ?? undefined} onClick={() => void choose()}>
          <code>{value ? value.replace(/^media\//, "").slice(0, 14) : "Choose…"}</code>
        </button>
        {value && <button class="od-clear" aria-label={`No ${label.toLowerCase()}`} data-tip={`No ${label.toLowerCase()}`}
          onClick={() => onPick(null)}><Icon name="close" size={12} /></button>}
      </span>
    </div>
  );
}

function Section({ title, children }: { title?: string; children: ComponentChildren }) {
  return <section class="od-section">{title && <h4>{title}</h4>}{children}</section>;
}

function Head({ icon, title, sub }: { icon: IconName; title: string; sub?: string }) {
  return (
    <header class="od-insp-head">
      <span class="od-insp-icon"><Icon name={icon} size={16} /></span>
      <h3>{title}</h3>
      {sub && <span class="od-insp-sub">{sub}</span>}
    </header>
  );
}

const TYPES: Record<string, [string, IconName]> = { text: ["Text", "text"], code: ["Code", "code"], math: ["Maths", "sigma"], image: ["Image", "image"],
  video: ["Video", "video"],
  shape: ["Shape", "shape"], line: ["Line", "line"], drawing: ["Drawing", "pen"], group: ["Group", "group"] };

const TIPS: [string, string][] = [["Double-click", "edit text, code or maths"], ["Right-click", "arrange, align, lock"],
  ["Tab", "select the next block"], ["Drop or paste", "add an image or a video"],
  ["Shift-click", "select several"], ["Ctrl+G", "group"], ["Ctrl+D", "duplicate"], ["Ctrl+S", "record a version"]];

export function Inspector({ editor, onEditHtml }: { editor: Editor; onEditHtml: () => void }) {
  const sel = editor.selection.value;
  const deck = useMemo(() => deckColours(serializeDoc(editor.doc.value)), [editor.doc.value]);
  const block = sel.length === 1 && editor.slide ? findBlock(editor.slide, sel[0]) : undefined;

  if (!block && editor.tool.value === "pen") {
    const pen = editor.pen.value;
    return (
      <div class="od-inspector" aria-label="Pen">
        <Head icon="pen" title="Pen" />
        <Section>
          <Colour label="Colour" value={pen.colour} deck={deck} onPick={(c) => (editor.pen.value = { ...pen, colour: c })} />
          <Num label="Thickness" unit="px" value={pen.size} range={{ min: 1, max: 40 }} onChange={(v) => (editor.pen.value = { ...pen, size: Math.max(1, v) })} />
        </Section>
        <p class="od-hint">Draw on the slide. Each stroke becomes a drawing you can move. Esc puts the pen down.</p>
      </div>
    );
  }
  if (!block) {
    const slide = editor.slide;
    const bg = slide?.attrs.find(([k]) => k === "data-background-color")?.[1] ?? null;
    const setBg = (v: string | null) => editor.edit("Background", (doc) => setSlideAttr(doc.slides[editor.current.value], "data-background-color", v), "bg");
    if (sel.length > 1) {
      return (
        <div class="od-inspector" aria-label="Selection">
          <Head icon="group" title={`${sel.length} blocks`} />
          <Section title="Align with each other">
            <div class="od-tool-row">
              <IconButton icon="edgeLeft" label="Align left edges" onClick={() => act.align(editor, "left")} />
              <IconButton icon="edgeHCentre" label="Align centres horizontally" onClick={() => act.align(editor, "hcentre")} />
              <IconButton icon="edgeRight" label="Align right edges" onClick={() => act.align(editor, "right")} />
              <IconButton icon="edgeTop" label="Align top edges" onClick={() => act.align(editor, "top")} />
              <IconButton icon="edgeVCentre" label="Align middles vertically" onClick={() => act.align(editor, "vcentre")} />
              <IconButton icon="edgeBottom" label="Align bottom edges" onClick={() => act.align(editor, "bottom")} />
              <IconButton icon="spreadX" label="Space evenly across (3 blocks or more)" disabled={sel.length < 3} onClick={() => act.distribute(editor, "x")} />
              <IconButton icon="spreadY" label="Space evenly down (3 blocks or more)" disabled={sel.length < 3} onClick={() => act.distribute(editor, "y")} />
            </div>
          </Section>
          <Section title="On the slide">
            <div class="od-tool-row">
              <IconButton icon="edgeHCentre" label="Centre horizontally on the slide" onClick={() => act.centre(editor, "x")} />
              <IconButton icon="edgeVCentre" label="Centre vertically on the slide" onClick={() => act.centre(editor, "y")} />
              <IconButton icon="centre" label="Centre on the slide" onClick={() => act.centre(editor, "both")} />
            </div>
          </Section>
          <Section>
            <button class="od-btn wide" onClick={() => { let g: string | null = null;
              editor.edit("Group", (doc) => { g = groupBlocks(doc.slides[editor.current.value], sel); });
              if (g) editor.selection.value = [g]; }}><Icon name="group" size={16} />Group them<kbd>Ctrl+G</kbd></button>
          </Section>
        </div>
      );
    }
    return (
      <div class="od-inspector" aria-label="Slide">
        <Head icon="layers" title="Slide" />
        <Section title="Background">
          <Colour label="Colour" value={bg} deck={deck} onPick={setBg} onClear={() => setBg(null)} />
        </Section>
        <Section title="Source">
          <button class="od-btn wide" onClick={onEditHtml}><Icon name="code" size={16} />Edit the slide's HTML<kbd>Alt+Shift+H</kbd></button>
        </Section>
        <details class="od-tips-box">
          <summary>Shortcuts</summary>
          <dl class="od-tips">
            {TIPS.map(([k, v]) => <div><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}
          </dl>
        </details>
      </div>
    );
  }

  const id = block.id;
  // changes with the same label merge into one undo step when they come quickly (a field dragged)
  const change = (label: string, f: (b: Block) => void, key = `${label}-${id}`) =>
    editor.edit(label, (doc) => {
      const s = doc.slides[editor.current.value];
      const b = findBlock(s, id);
      if (b) { f(b); s.dirty = true; }
    }, key);
  const fr = frame(block);
  const textColour = getStyle(block.content, "color");
  const [title, icon] = TYPES[block.type] ?? [block.type, "shape"];

  return (
    <div class="od-inspector" aria-label={title}>
      <Head icon={icon} title={title} />

      {block.type === "text" && (() => {
        const el = blockElement(block);
        const font = readBox(el, "font-family"), colour = readBox(el, "color"), align = readBox(el, "text-align"), lh = readBox(el, "line-height");
        const bg = boxOwn(block, "background-color"), para = boxOwn(block, "para");
        // read when used: editing may have started after this panel was drawn (a new text box)
        const liveSession = () => (editor.textSession?.id === id ? editor.textSession : null);
        /** Set a box property: in the document, and in the box if it is being edited. */
        const setBox = (label: string, prop: BoxProp, value: string | null, merge = false) => {
          const live = liveSession();
          if (live) editor.syncText?.();
          change(label, (b) => setBoxStyle(b, prop, value), merge ? `box-${prop}-${id}` : undefined);
          if (live) { setBoxStyleLive(live.el, prop, value); live.rebase(); }
        };
        const fontValue = font.mixed ? "mixed" : font.value ? (FONTS.find((f) => fontKey(f.css) === fontKey(font.value!))?.css ?? font.value) : "";
        const fontOptions: [string, string][] = [
          ...(font.mixed ? [["mixed", "Mixed"] as [string, string]] : []), ["", "Deck default"],
          ...FONTS.map((f) => [f.css, f.label] as [string, string]),
          ...(fontValue && fontValue !== "mixed" && !FONTS.some((f) => f.css === fontValue) ? [[fontValue, fontValue.split(",")[0].replace(/["']/g, "")] as [string, string]] : []),
        ];
        return (
          <Section>
            <Select label="Font" value={fontValue} options={fontOptions}
              onChange={(v) => v !== "mixed" && setBox("Font", "font-family", v || null)} />
            <Num label="Size" unit="%" value={contentScale(block)} step={5} range={{ min: 10, max: 400 }}
              onChange={(v) => { change("Text size", (b) => setContentScale(b, v), `scale-${id}`); const live = liveSession(); if (live) live.el.style.fontSize = v === 100 ? "" : `${Math.round(v)}%`; }} />
            <Colour label="Colour" value={colour.mixed ? null : hex(colour.value)} mixed={colour.mixed} deck={deck}
              onPick={(c) => setBox("Text colour", "color", c)}
              onClear={() => setBox("Text colour", "color", null)} />
            <Colour label="Background" value={hex(bg)} deck={deck}
              onPick={(c) => setBox("Background", "background-color", c)}
              onClear={() => setBox("Background", "background-color", null)} />
            <Segmented label="Align" value={align.mixed ? "" : align.value ?? "center"}
              options={[["left", "Align left", "alignLeft"], ["center", "Centre", "alignCenter"], ["right", "Align right", "alignRight"], ["justify", "Justify", "alignJustify"]]}
              onChange={(v) => setBox("Alignment", "text-align", v)} />
            <div class="od-num"><span>Line spacing</span>
              <span class="od-colour-ctl">
                <Combo label="Line spacing" value={lh.mixed ? null : num(lh.value)} placeholder={lh.mixed ? "Mixed" : "1.3 theme"}
                  presets={[0.8, 0.9, 1, 1.1, 1.15, 1.2, 1.3, 1.5, 1.75, 2]} min={0.5} max={4} range={{ min: 0.5, max: 3, round: 0.05 }} class={lh.value || lh.mixed ? "short" : ""}
                  onApply={(v) => setBox("Line spacing", "line-height", round(v), true)} />
                {(lh.value || lh.mixed) && <button class="od-clear" aria-label="Line spacing of the theme" data-tip="Back to the theme's spacing"
                  onClick={() => setBox("Line spacing", "line-height", null)}><Icon name="close" size={12} /></button>}
              </span>
            </div>
            <div class="od-num"><span>Paragraph spacing</span>
              <span class="od-colour-ctl">
                <Combo label="Paragraph spacing" unit="em" value={num(para)} placeholder="0.25"
                  presets={[0, 0.1, 0.25, 0.5, 0.75, 1, 1.5]} min={0} max={4} range={{ min: 0, max: 2, round: 0.05 }} class={para ? "short" : ""}
                  onApply={(v) => setBox("Paragraph spacing", "para", `${round(v)}em`, true)} />
                {para && <button class="od-clear" aria-label="Paragraph spacing of the theme" data-tip="Back to the theme's spacing"
                  onClick={() => setBox("Paragraph spacing", "para", null)}><Icon name="close" size={12} /></button>}
              </span>
            </div>
            <p class="od-hint">For the whole box. To style part of the text, double-click it and use the toolbar. Maths in the text: <code>$…$</code> or <code>\(…\)</code>.</p>
            {(() => {
              const messy = tidyHtml(block.inner) !== reserialised(block.inner);
              return (
                <button class="od-btn wide" disabled={!messy} title={messy ? undefined : "Nothing to clean in this block"}
                  onClick={() => { editor.flushText?.(); change("Clean up formatting", (b) => { b.inner = tidyHtml(b.inner); }); }}>
                  <Icon name="eraser" size={16} />Clean up formatting</button>
              );
            })()}
            <p class="od-hint">Makes typed and pasted lines one kind of paragraph, and removes styles pasted from elsewhere.</p>
            {preCode(block) && <button class="od-btn wide" onClick={() => { editor.flushText?.(); act.convertToCode(editor); }}>
              <Icon name="code" size={16} />Convert to code block</button>}
          </Section>
        );
      })()}

      {block.type === "code" && (() => {
        const cs = codeSpec(block);
        /** Change a setting: a block being typed in is closed first (its text is kept). */
        const set = (label: string, patch: Partial<CodeSpec>, key?: string) => {
          editor.flushText?.();
          change(label, (b) => setCode(b, patch), key);
        };
        return (
          <Section>
            <Select label="Language" value={cs.language} options={LANGUAGES}
              onChange={(v) => { rememberCodeLanguage(v); set("Code language", { language: v }); }} />
            <Segmented label="Theme" value={cs.theme} options={[["paper", "Paper"], ["ink", "Ink"], ["bare", "Bare"]]}
              onChange={(v) => set("Code theme", { theme: v as CodeSpec["theme"] })} />
            {cs.theme === "bare" && <Colour label="Colour" value={getStyle(block.content, "color")} deck={deck}
              onPick={(c) => { editor.flushText?.(); change("Code colour", (b) => setStyle(b.content, "color", c)); }}
              onClear={() => { editor.flushText?.(); change("Code colour", (b) => setStyle(b.content, "color", null)); }} />}
            {cs.theme === "bare" && <p class="od-hint">Bare takes this colour (the slide's text colour if none) and derives the syntax colours from it. On photos use Ink; Bare suits plain dark or white slides.</p>}
            <div class="od-num"><span>Size</span>
              <Combo label="Code size" unit="px" value={cs.size} presets={[12, 14, 16, 18, 20, 22, 24, 28, 32]} min={6} max={96} range={{ min: 8, max: 48 }}
                onApply={(v) => set("Code size", { size: v }, `code-size-${id}`)} />
            </div>
            <Switch label="Line numbers" checked={cs.numbers} onChange={(v) => set("Line numbers", { numbers: v })} />
            <Switch label="Frame" hint="A header with the language or a file name" checked={cs.frame !== null}
              onChange={(v) => set("Code frame", { frame: v ? "" : null })} />
            {cs.frame !== null && <TextField label="File name" value={cs.frame} placeholder={LANGUAGES.find(([k]) => k === cs.language)?.[1] ?? ""}
              onChange={(v) => set("Code frame", { frame: v.trim() })} />}
            <TextField label="Highlight lines" value={cs.highlight} placeholder="e.g. 3-5, 8"
              onChange={(v) => set("Highlight lines", { highlight: v })} />
            <Switch label="Wrap long lines" checked={cs.wrap} onChange={(v) => set("Wrap", { wrap: v })} />
            <p class="od-hint">Double-click the block to type. Tab and Shift+Tab indent, Enter keeps the indentation.</p>
          </Section>
        );
      })()}

      {block.type === "math" && (
        <Section title="LaTeX">
          <textarea class="od-tex" rows={5} spellcheck={false} value={mathTex(block)} placeholder="\int_0^\infty e^{-x^2}\,dx"
            onInput={(e) => change("Edit maths", (b) => setMathTex(b, (e.target as HTMLTextAreaElement).value), `tex-${id}`)} />
          <label class="od-check">
            <input type="checkbox" checked={attr(block.content, "data-math-display") === "true"}
              onChange={(e) => change("Display mode", (b) => setAttr(b.content, "data-math-display",
                (e.target as HTMLInputElement).checked ? "true" : "false"))} />
            <span class="od-switch" aria-hidden="true" />
            <span>Display style<small>Larger fractions, sums and integrals</small></span>
          </label>
          <Num label="Size" unit="%" value={contentScale(block)} step={5} range={{ min: 10, max: 400 }} onChange={(v) => change("Size", (b) => setContentScale(b, v), `scale-${id}`)} />
          <Colour label="Colour" value={textColour} deck={deck}
            onPick={(c) => change("Colour", (b) => setStyle(b.content, "color", c))}
            onClear={() => change("Colour", (b) => setStyle(b.content, "color", null))} />
        </Section>
      )}

      {block.type === "shape" && (() => {
        const sh = shapeSpec(block);
        const symbol = sh.type.startsWith("symbol-");
        const transparent = /rgba\(.*,\s*0\)$/.test(sh.fill);
        return (
          <Section title="Shape">
            {!symbol && <Select label="Kind" value={sh.type} options={SHAPES as [string, string][]}
              onChange={(v) => change("Shape", (b) => setShape(b, { type: v }))} />}
            <Colour label="Fill" value={transparent ? null : sh.fill} deck={deck}
              onPick={(c) => change("Fill", (b) => setShape(b, { fill: c }))}
              onClear={symbol ? undefined : () => change("Fill", (b) => setShape(b, { fill: "rgba(0, 0, 0, 0)" }))} />
            {!symbol && <>
              <Colour label="Border" value={sh.stroke && sh.strokeWidth > 0 ? sh.stroke : null} deck={deck}
                onPick={(c) => change("Border", (b) => setShape(b, { stroke: c, strokeWidth: sh.strokeWidth || 2 }))}
                onClear={() => change("Border", (b) => setShape(b, { stroke: null, strokeWidth: 0 }))} />
              {sh.stroke && sh.strokeWidth > 0 && (
                <Num label="Border width" unit="px" value={sh.strokeWidth} range={{ min: 0, max: 40 }}
                  onChange={(v) => change("Border", (b) => setShape(b, { strokeWidth: Math.max(0, v) }))} />
              )}
              {sh.type === "rect" && (
                <Num label="Corners" unit="px" value={sh.radius} range={{ min: 0, max: 100 }}
                  onChange={(v) => change("Corners", (b) => setShape(b, { radius: Math.max(0, v) }), `radius-${id}`)} />
              )}
            </>}
          </Section>
        );
      })()}

      {block.type === "line" && (() => {
        const ls = lineSpec(block);
        const upd = (patch: Parameters<typeof setLine>[3], key?: string) =>
          change("Line", (b) => { const e = lineEnds(b); setLine(b, e.p1, e.p2, patch); }, key);
        const caps: [string, string][] = [["none", "None"], ["line-arrow", "Open arrow"], ["arrow", "Filled arrow"]];
        return (
          <Section title="Line">
            <Colour label="Colour" value={ls.color} deck={deck} onPick={(c) => upd({ color: c })} />
            <Num label="Width" unit="px" value={ls.width} range={{ min: 1, max: 40 }} onChange={(v) => upd({ width: Math.max(1, v) })} />
            <Select label="Start" value={ls.start} options={caps} onChange={(v) => upd({ start: v })} />
            <Select label="End" value={ls.end} options={caps} onChange={(v) => upd({ end: v })} />
            <Segmented label="Style" value={ls.style === "dashed" ? "dashed" : "solid-rounded"}
              options={[["solid-rounded", "Solid"], ["dashed", "Dashed"]]} onChange={(v) => upd({ style: v })} />
          </Section>
        );
      })()}

      {block.type === "image" && (() => {
        const c = imageCrop(block);
        const pct = (v: number) => Math.round(v * 1000) / 10;
        const trim = { left: c.x, right: 1 - c.x - c.width, top: c.y, bottom: 1 - c.y - c.height };
        const setTrim = (side: keyof typeof trim, value: number) => {
          const t = { ...trim, [side]: Math.max(0, Math.min(0.95, value / 100)) };
          const width = 1 - t.left - t.right, height = 1 - t.top - t.bottom;
          if (width < 0.02 || height < 0.02) return;
          change("Crop", (b) => setImageCrop(b, { x: t.left, y: t.top, width, height }), `crop-${id}-${side}`);
        };
        const cropped = trim.left || trim.right || trim.top || trim.bottom;
        return (<>
          <Section title="Picture">
            <button class="od-btn wide" disabled={isLocked(block)} onClick={() => void act.replaceImage(editor)}>
              <Icon name="image" size={16} />Replace image…</button>
            <p class="od-hint">Keeps the position and width; the height follows the new picture.</p>
          </Section>
          <Section title="Crop, in % of the image">
            <div class="od-grid2">
              <Num prefix label="L" value={pct(trim.left)} unit="%" range={CROP} onChange={(v) => setTrim("left", v)} />
              <Num prefix label="R" value={pct(trim.right)} unit="%" range={CROP} onChange={(v) => setTrim("right", v)} />
              <Num prefix label="T" value={pct(trim.top)} unit="%" range={CROP} onChange={(v) => setTrim("top", v)} />
              <Num prefix label="B" value={pct(trim.bottom)} unit="%" range={CROP} onChange={(v) => setTrim("bottom", v)} />
            </div>
            {cropped ? <button class="od-btn wide" onClick={() => change("Remove crop", (b) => setImageCrop(b, { x: 0, y: 0, width: 1, height: 1 }))}>Remove crop</button> : null}
          </Section>
        </>);
      })()}

      {block.type === "video" && (() => {
        const v = videoSpec(block);
        const fail = (msg: string) => (editor.message.value = msg);
        return (
          <Section title="Video">
            <ImageField label="Poster" value={v.poster} deck={editor.name} onError={fail}
              onPick={(src) => change("Poster", (b) => setVideo(b, { poster: src }))} />
            <ImageField label="Print image" value={v.print} deck={editor.name} onError={fail}
              onPick={(src) => change("Print image", (b) => setVideo(b, { print: src }))} />
            <label class="od-check">
              <input type="checkbox" checked={v.autoplay}
                onChange={(e) => change("Autoplay", (b) => setVideo(b, { autoplay: (e.target as HTMLInputElement).checked }))} />
              <span class="od-switch" aria-hidden="true" />
              <span>Play on slide<small>From the start, each time the slide is shown</small></span>
            </label>
            <label class="od-check">
              <input type="checkbox" checked={v.loop}
                onChange={(e) => change("Loop", (b) => setVideo(b, { loop: (e.target as HTMLInputElement).checked }))} />
              <span class="od-switch" aria-hidden="true" />
              <span>Loop<small>Off: the last frame stays on screen</small></span>
            </label>
            <p class="od-hint">The poster shows before playback, the print image in PDFs (the poster if none): use the clip's first and last frames.</p>
          </Section>
        );
      })()}

      {block.type === "drawing" && (() => {
        const tpl = document.createElement("template");
        tpl.innerHTML = block.inner;
        const current = tpl.content.querySelector("path")?.getAttribute("fill") ?? "#000000";
        return (
          <Section title="Ink">
            <Colour label="Colour" value={current} deck={deck} onPick={(c) => change("Colour", (b) => {
              const t = document.createElement("template");
              t.innerHTML = b.inner;
              t.content.querySelectorAll("path").forEach((el) => el.setAttribute("fill", c));
              b.inner = t.innerHTML;
            })} />
          </Section>
        );
      })()}

      {block.type === "group" && (
        <Section>
          <button class="od-btn wide" onClick={() => { let kids: string[] = [];
            editor.edit("Ungroup", (doc) => { kids = ungroupBlock(doc.slides[editor.current.value], id); });
            editor.selection.value = kids; }}><Icon name="group" size={16} />Ungroup<kbd>Ctrl+Shift+G</kbd></button>
        </Section>
      )}

      {block.type !== "group" && block.type !== "line" && (
        <Section title="Layout">
          <div class="od-grid2">
            <Num prefix label="X" value={fr.left} range={{ min: 0, max: editor.deck.meta.width }} onChange={(v) => change("Move", (b) => setFrame(b, { left: v }))} />
            <Num prefix label="Y" value={fr.top} range={{ min: 0, max: editor.deck.meta.height }} onChange={(v) => change("Move", (b) => setFrame(b, { top: v }))} />
            <Num prefix label="W" value={fr.width} range={{ min: 1, max: editor.deck.meta.width }} onChange={(v) => change("Resize", (b) => setFrame(b, { width: v }))} />
            <Num prefix label="H" value={fr.height} range={{ min: 1, max: editor.deck.meta.height }} onChange={(v) => change("Resize", (b) => setFrame(b, { height: v }))} />
          </div>
          <Num label="Rotation" unit="°" value={rotation(block)} range={{ min: -180, max: 180 }} onChange={(v) => change("Rotate", (b) => setRotation(b, v))} />
          <Num label="Opacity" unit="%" value={opacity(block)} step={5} range={{ min: 0, max: 100 }} onChange={(v) => change("Opacity", (b) => setOpacity(b, v), `opacity-${id}`)} />
          <div class="od-num"><span>On the slide</span>
            <span class="od-tool-row">
              <IconButton icon="edgeHCentre" label="Centre horizontally on the slide" disabled={isLocked(block)} onClick={() => act.centre(editor, "x")} />
              <IconButton icon="edgeVCentre" label="Centre vertically on the slide" disabled={isLocked(block)} onClick={() => act.centre(editor, "y")} />
              <IconButton icon="centre" label="Centre on the slide" disabled={isLocked(block)} onClick={() => act.centre(editor, "both")} />
            </span>
          </div>
        </Section>
      )}

      <Section>
        <label class="od-check">
          <input type="checkbox" checked={isLocked(block)} onChange={(e) => act.lock(editor, (e.target as HTMLInputElement).checked)} />
          <span class="od-switch" aria-hidden="true" />
          <span>Locked<small>Not moved, resized or picked on the slide (Ctrl+L)</small></span>
        </label>
      </Section>
    </div>
  );
}
