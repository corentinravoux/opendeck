// A number field with presets, for text size and spacing: type any value (Enter or leaving
// the field applies it, Escape puts the shown value back), ↑ / ↓ step through the presets, or
// pick one from the list, or (with a `range`) drag it sideways. `value` null shows the
// placeholder ("Mixed", the deck default…).
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../app/icons";
import { useScrub, type Range } from "./scrub";

export function Combo({ label, value, presets, format = (v) => String(v), unit, min, max, placeholder, onApply, onDone, class: cls = "", range }: {
  label: string;
  value: number | null;
  presets: number[];
  format?: (v: number) => string;
  unit?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  onApply: (v: number) => void;
  /** after Escape, or Enter with nothing to apply: give the focus back (to the text being edited) */
  onDone?: () => void;
  class?: string;
  /** drag the field sideways over this range (see scrub.ts) */
  range?: Range;
}) {
  const shown = value === null ? "" : format(value);
  const [text, setText] = useState(shown);
  const [open, setOpen] = useState(false);
  const typing = useRef(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (!typing.current) setText(shown); }, [shown]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [open]);

  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const apply = (v: number) => {
    typing.current = false;
    setOpen(false);
    const c = clamp(v);
    setText(format(c));
    onApply(c);
  };
  /** Apply the typed value; false if there was nothing (new and valid) to apply. */
  const fromText = () => {
    const v = parseFloat(text.replace(",", "."));
    if (Number.isFinite(v) && text.trim() !== shown) { apply(v); return true; }
    typing.current = false;
    setText(shown);
    return false;
  };
  const step = (dir: 1 | -1) => {
    const typed = parseFloat(text.replace(",", "."));
    const cur = Number.isFinite(typed) ? typed : value ?? presets[0];
    const next = dir > 0 ? presets.find((p) => p > cur + 1e-6) : [...presets].reverse().find((p) => p < cur - 1e-6);
    if (next !== undefined) apply(next);
  };

  const scrub = useScrub(value, range, (v) => apply(v));

  return (
    <span class={`look-field small od-combo ${cls}${scrub.cls}`} ref={ref} {...scrub.props}>
      <input aria-label={label} title={label} value={text} placeholder={placeholder} inputMode="decimal" spellcheck={false}
        onFocus={(e) => { typing.current = true; (e.target as HTMLInputElement).select(); }}
        onInput={(e) => setText((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => {
          // applying puts the focus back itself (on what it changed): only an empty Enter needs onDone
          if (e.key === "Enter") { e.preventDefault(); if (!fromText()) onDone?.(); }
          else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); typing.current = false; setText(shown); onDone?.(); }
          else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); step(e.key === "ArrowUp" ? 1 : -1); }
        }}
        onBlur={() => { if (typing.current) fromText(); }} />
      {unit && <i>{unit}</i>}
      <button type="button" class="od-combo-open" aria-label={`${label}: presets`} aria-expanded={open} tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((v) => !v)}><Icon name="down" size={14} /></button>
      {open && (
        <div class="look-list od-combo-list od-pop" role="listbox" aria-label={label}>
          {presets.map((p) => (
            <button type="button" class={`look-menu${value !== null && Math.abs(p - value) < 1e-6 ? " on" : ""}`} role="option" aria-selected={value !== null && Math.abs(p - value) < 1e-6}
              onMouseDown={(e) => e.preventDefault()} onClick={() => apply(p)}>{format(p)}{unit ? ` ${unit}` : ""}</button>
          ))}
        </div>
      )}
    </span>
  );
}
