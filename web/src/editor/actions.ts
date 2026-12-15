// Block actions shared by the right-click menu, the keyboard and the side panel. Locked blocks
// are left out of anything that would move or delete them.
import { blocksOf, duplicateBlocks, findBlock, groupBlocks, isLocked, moveBlock, removeBlocks, reorder, setLocked, ungroupBlock, type ZMove } from "../model/ops";
import { alignTo, centreOnSlide, distribute, type Edge, type Moves } from "./arrange";
import { copyStyle, pasteStyle } from "./styleclip";
import { convertToCode } from "../model/code";
import { replaceImage } from "../model/ops";
import { pickFile, upload } from "./media";
import type { Editor } from "./store";

/** Selected (or given) blocks that are not locked. */
export function unlocked(editor: Editor, ids: string[] = editor.selection.value): string[] {
  return ids.filter((id) => { const b = findBlock(editor.slide, id); return !!b && !isLocked(b); });
}

function onSlide(editor: Editor, label: string, recipe: (s: Editor["slide"]) => void, key?: string) {
  editor.edit(label, (doc) => { const s = doc.slides[editor.current.value]; recipe(s); s.dirty = true; }, key);
}

function move(editor: Editor, label: string, moves: Moves) {
  const ids = Object.keys(moves).filter((id) => Math.abs(moves[id][0]) > 1e-6 || Math.abs(moves[id][1]) > 1e-6);
  if (ids.length) onSlide(editor, label, (s) => ids.forEach((id) => moveBlock(findBlock(s, id)!, moves[id][0], moves[id][1])));
}

const boxes = (editor: Editor, ids: string[]) => (ids.length ? editor.measure?.(ids) ?? null : null);

export const act = {
  /** Centre the selection on the slide (as a whole). */
  centre(editor: Editor, axis: "x" | "y" | "both") {
    const b = boxes(editor, unlocked(editor));
    if (b) move(editor, "Centre on slide", centreOnSlide(b, editor.deck.meta, axis));
  },
  /** Line the selected blocks up with each other (two or more). */
  align(editor: Editor, edge: Edge) {
    const ids = unlocked(editor);
    const b = ids.length > 1 ? boxes(editor, ids) : null;
    if (b) move(editor, "Align", alignTo(b, edge));
  },
  /** Equal gaps between the selected blocks (three or more). */
  distribute(editor: Editor, axis: "x" | "y") {
    const ids = unlocked(editor);
    const b = ids.length > 2 ? boxes(editor, ids) : null;
    if (b) move(editor, "Distribute", distribute(b, axis));
  },
  arrange(editor: Editor, how: ZMove) {
    const sel = editor.selection.value;
    if (sel.length) onSlide(editor, "Arrange", (s) => reorder(s, sel, how));
  },
  nudge(editor: Editor, dx: number, dy: number) {
    const ids = unlocked(editor);
    if (ids.length) onSlide(editor, "Nudge", (s) => ids.forEach((id) => moveBlock(findBlock(s, id)!, dx, dy)), "nudge");
  },
  duplicate(editor: Editor) {
    const sel = editor.selection.value;
    if (!sel.length) return;
    let made: string[] = [];
    onSlide(editor, "Duplicate", (s) => { made = duplicateBlocks(s, sel, 20, 20); });
    editor.selection.value = made;
  },
  remove(editor: Editor) {
    const ids = unlocked(editor);
    if (!ids.length) return;
    onSlide(editor, "Delete", (s) => removeBlocks(s, ids));
    editor.selection.value = editor.selection.value.filter((id) => !ids.includes(id));
  },
  group(editor: Editor) {
    const ids = unlocked(editor);
    if (ids.length < 2) return;
    let g: string | null = null;
    onSlide(editor, "Group", (s) => { g = groupBlocks(s, ids); });
    if (g) editor.selection.value = [g];
  },
  ungroup(editor: Editor) {
    let kids: string[] = [];
    const sel = editor.selection.value;
    onSlide(editor, "Ungroup", (s) => { kids = sel.flatMap((id) => ungroupBlock(s, id)); });
    if (kids.length) editor.selection.value = kids;
  },
  /** Lock or unlock the selection (Ctrl+L toggles: all locked → unlock, else lock). */
  lock(editor: Editor, on?: boolean) {
    const sel = editor.selection.value;
    if (!sel.length) return;
    const lock = on ?? unlocked(editor).length > 0;
    onSlide(editor, lock ? "Lock" : "Unlock", (s) => sel.forEach((id) => { const b = findBlock(s, id); if (b) setLocked(b, lock); }));
  },
  copyStyle(editor: Editor) {
    const sel = editor.selection.value;
    const b = sel.length === 1 ? findBlock(editor.slide, sel[0]) : undefined;
    if (b) editor.styleClip.value = copyStyle(b);
  },
  pasteStyle(editor: Editor) {
    const clip = editor.styleClip.value, ids = unlocked(editor);
    if (clip && ids.length) onSlide(editor, "Paste style", (s) => ids.forEach((id) => pasteStyle(findBlock(s, id)!, clip)));
  },
  /** Turn the selected text box holding only <pre> code into a code block. */
  convertToCode(editor: Editor) {
    const sel = editor.selection.value;
    if (sel.length === 1) onSlide(editor, "Convert to code block", (s) => { const b = findBlock(s, sel[0]); if (b) convertToCode(b); });
  },
  /** Replace the selected image's picture (same position and width; the crop is reset). */
  async replaceImage(editor: Editor) {
    const sel = editor.selection.value;
    if (sel.length !== 1) return;
    const file = await pickFile("image/*");
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file);
      const natural = { width: bmp.width, height: bmp.height };
      bmp.close();
      const { src } = await upload(editor.name, file, file.name);
      onSlide(editor, "Replace image", (s) => { const b = findBlock(s, sel[0]); if (b) replaceImage(b, src, natural); });
    } catch (err) {
      editor.message.value = `${file.name}: ${(err as Error).message}`;
    }
  },
  /** Select every block of the slide that is not locked. */
  selectAll(editor: Editor) {
    editor.selection.value = unlocked(editor, blocksOf(editor.slide.items).map((b) => b.id));
  },
};
