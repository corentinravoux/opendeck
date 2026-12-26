// Edit the HTML of the current slide directly (Alt+Shift+H), as in slides.com.
import { useState } from "preact/hooks";
import { Modal, ModalHead, Note } from "../app/ui";
import { parseSection } from "../model/parse";
import { slideHtml } from "../model/serialize";
import type { Editor } from "./store";

export function SlideHtml({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [html, setHtml] = useState(() => slideHtml(editor.slide));
  const [error, setError] = useState("");
  const apply = () => {
    let parsed;
    try {
      parsed = parseSection(html.trim());
    } catch {
      setError("The HTML must be one <section> element (one slide).");
      return;
    }
    const at = editor.current.value;
    editor.edit("Edit slide HTML", (doc) => {
      const old = doc.slides[at];
      doc.slides[at] = { ...parsed, before: old.before, dirty: true };
    });
    editor.selection.value = [];
    onClose();
  };
  return (
    <Modal label="Slide HTML" onClose={onClose} class="od-html">
      <ModalHead title={`HTML of slide ${editor.current.value + 1}`} sub="One <section>; Ctrl+Z undoes the change." />
      <textarea class="look-field look-code" spellcheck={false} aria-label="HTML" value={html} onInput={(e) => setHtml((e.target as HTMLTextAreaElement).value)} />
      {error && <Note bad text={error} />}
      <footer class="look-actions">
        <button class="look-button" onClick={onClose}>Cancel</button>
        <button class="look-button main" onClick={apply}>Apply</button>
      </footer>
    </Modal>
  );
}
