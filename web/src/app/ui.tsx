// Small building blocks shared by the chrome: icon buttons, dialogs, menus.
import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { signal } from "@preact/signals";
import { Icon, type IconName } from "./icons";
import { theme, toggleTheme } from "./theme";

type ButtonProps = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "icon" | "label">;

/** A square icon button with a tooltip; `label` is its accessible name and tooltip. */
export function IconButton({ icon, label, tip, size = 20, class: cls = "", pressed, ...rest }: ButtonProps & {
  icon: IconName; label: string; tip?: string; size?: number; class?: string; pressed?: boolean;
}) {
  return (
    <button {...rest} type="button" class={`look-tool${pressed ? " on" : ""} ${cls}`} aria-label={label}
      aria-pressed={pressed === undefined ? undefined : pressed} data-tip={tip ?? label}>
      <Icon name={icon} size={size} />
    </button>
  );
}

/** What the theme button does now, in words. */
export const themeLabel = () => (theme.value === "dark" ? "Light theme" : "Dark theme");

export function ThemeToggle() {
  return <IconButton icon={theme.value === "dark" ? "sun" : "moon"} label={themeLabel()} onClick={toggleTheme} />;
}

/** A modal dialog: Escape or a click on the backdrop closes it (unless `busy`). */
export function Modal({ label, onClose, busy = false, class: cls = "", children }: {
  label: string; onClose: () => void; busy?: boolean; class?: string; children: ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) { e.stopPropagation(); onClose(); }
    };
    addEventListener("keydown", onKey, true);
    const first = box.current?.querySelector<HTMLElement>("[autofocus]")
      ?? box.current?.querySelector<HTMLElement>(".look-button.main:not(:disabled), input[type=text], input:not([type]), textarea");
    first?.focus();
    return () => removeEventListener("keydown", onKey, true);
  }, [busy]);
  return (
    <div class="od-modal-back" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div class={`look look-dialog od-modal ${cls}`} role="dialog" aria-modal="true" aria-label={label} ref={box}>{children}</div>
    </div>
  );
}

/** Title of a dialog, and one sentence under it. `onClose` adds a Close button, for a dialog without buttons at its end. */
export function ModalHead({ title, sub, onClose }: { title: ComponentChildren; sub?: ComponentChildren; onClose?: () => void }) {
  return (
    <header class="od-modal-head">
      <div>
        <h2 class="look-section">{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {onClose && <button type="button" class="look-button" onClick={onClose}>Close</button>}
    </header>
  );
}

/** What went wrong (or right), in words; `children` is what to do about it. */
export function Note({ bad = false, text, children }: { bad?: boolean; text: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class={`od-note${bad ? " bad" : ""}`} role={bad ? "alert" : "status"}>
      <Icon name={bad ? "warning" : "check"} size={20} /><span>{text}</span>{children}
    </div>
  );
}

export interface MenuItem { label: string; run: () => void; danger?: boolean }

/** A button that opens a short list of actions. */
export function Menu({ icon = "dots", label, items }: { icon?: IconName; label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("pointerdown", away);
    addEventListener("keydown", esc);
    ref.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div class="od-menu-wrap" ref={ref}>
      <IconButton icon={icon} label={label} pressed={open} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} />
      {open && (
        <div class="look-list od-menu od-pop" role="menu">
          {items.map((it) => (
            <button type="button" role="menuitem" class={`look-menu${it.danger ? " bad" : ""}`} onClick={() => { setOpen(false); it.run(); }}>{it.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

interface Ask { title: string; body: string; ok: string; cancel: string | null; danger: boolean; resolve: (yes: boolean) => void }
const asking = signal<Ask | null>(null);

/** A question in the app's own dialog (not the browser's confirm): true when the user agrees. */
export function ask(o: { title: string; body: string; ok: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => { asking.value = { ...o, cancel: "Cancel", danger: !!o.danger, resolve }; });
}

/** A message in the app's own dialog (not the browser's alert). */
export function tell(o: { title: string; body: string }): Promise<void> {
  return new Promise((resolve) => { asking.value = { ...o, ok: "OK", cancel: null, danger: false, resolve: () => resolve() }; });
}

/** Where ask() and tell() show; mounted once at the root of the app. */
export function DialogHost() {
  const d = asking.value;
  if (!d) return null;
  const close = (yes: boolean) => { asking.value = null; d.resolve(yes); };
  return (
    <Modal label={d.title} onClose={() => close(false)} class="od-ask">
      <ModalHead title={d.title} />
      <p class="od-ask-body">{d.body}</p>
      <footer class="look-actions">
        {d.cancel && <button class="look-button" onClick={() => close(false)}>{d.cancel}</button>}
        <button class={`look-button ${d.danger ? "bad" : "main"}`} autofocus onClick={() => close(true)}>{d.ok}</button>
      </footer>
    </Modal>
  );
}
