// A deck in the editor: the bar above, the blocks to add on the left, the slide on its desk with the
// strip of slides under it, and the side panel (block settings, layers, history) on the right.
// The class "look" is on the bar, the columns and the dialogs, never on a parent of a slide.
import { useEffect, useRef, useState } from "preact/hooks";
import { Canvas } from "../editor/Canvas";
import { handleKey } from "../editor/keys";
import { Layers } from "../editor/Layers";
import { Inspector } from "../editor/Inspector";
import { History } from "../editor/History";
import { Library } from "../editor/Library";
import { SlideHtml } from "../editor/SlideHtml";
import { insertMedia, mediaFiles } from "../editor/media";
import { onCopy, onPaste } from "../editor/clipboard";
import { addSlide, duplicateSlide, moveSlide, removeSlide } from "../model/ops";
import { codeBlock, mathBlock, shapeBlock, textBlock } from "../model/factory";
import { lastCodeLanguage } from "../editor/prefs";
import type { Block, Slide } from "../model/types";
import { openEditor, type Editor, type SaveState } from "../editor/store";
import { snapGuides, toggleSnapGuides } from "../editor/prefs";
import { slideHtml } from "../model/serialize";
import { api, type Deck } from "./api";
import { ExportDialog } from "./ExportDialog";
import { Icon, type IconName } from "./icons";
import { renderSlide } from "./slide";
import { toggleTheme } from "./theme";
import { IconButton, Menu, ask, tell, themeLabel } from "./ui";

declare global {
  interface Window { opendeckFlush?: () => Promise<boolean> }
}

const THUMB = 118;

function SlideThumb({ html, deck, n, active, onClick }: {
  html: string; deck: Deck; n: number; active: boolean; onClick: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef(false);
  useEffect(() => {
    const el = ref.current!;
    if (seen.current) {
      renderSlide(el, html, deck.name, deck.meta, THUMB);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        seen.current = true;
        renderSlide(el, html, deck.name, deck.meta, THUMB);
        io.disconnect();
      }
    }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [html]);
  return (
    <button class={`od-slide-thumb${active ? " active" : ""}`} onClick={onClick} aria-label={`Slide ${n}`} aria-current={active}>
      <div ref={ref} class="od-slide-box" style={{ width: `${THUMB}px`, height: `${(deck.meta.height * THUMB) / deck.meta.width}px` }} />
      <span class="look-muted od-slide-n">{n}</span>
    </button>
  );
}

const SAVE_LABEL: Record<SaveState, string> = { saved: "Saved", dirty: "Edited", saving: "Saving", conflict: "Changed elsewhere", error: "Not saved" };

/** The deck title in the top bar: click to rename the deck in place (its folder follows). */
function DeckTitle({ editor, name, onRenamed, editing, setEditing }: {
  editor: Editor; name: string; onRenamed: (name: string) => void; editing: boolean; setEditing: (v: boolean) => void;
}) {
  const [value, setValue] = useState(editor.deck.meta.title);
  const input = useRef<HTMLInputElement>(null);
  const open = useRef(false); // Enter, then the blur of the removed input: rename once
  // entering edit mode is handled during render, not in an effect: an effect runs after paint and
  // would reset what was already typed (fast typing, tests) back to the old title
  const was = useRef(false);
  if (editing !== was.current) {
    was.current = editing;
    open.current = editing;
    if (editing && value !== editor.deck.meta.title) setValue(editor.deck.meta.title);
  }
  useEffect(() => { if (editing) input.current?.select(); }, [editing]);
  const done = async (keep: boolean) => {
    if (!open.current) return;
    open.current = false;
    setEditing(false);
    const t = value.trim();
    if (!keep || !t || t === editor.deck.meta.title) return;
    try {
      const renamed = await editor.rename(t);
      if (renamed) onRenamed(renamed);
    } catch (e) {
      await tell({ title: "The deck was not renamed", body: (e as Error).message });
    }
  };
  if (editing) {
    return (
      <input ref={input} class="look-field small od-deck-title-input" value={value} aria-label="Deck title"
        onInput={(e) => setValue((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => { if (e.key === "Enter") void done(true); if (e.key === "Escape") { e.stopPropagation(); void done(false); } }}
        onBlur={() => void done(true)} />
    );
  }
  return (
    <button class="look-tab od-deck-title" title={`${name}: click to rename (the folder follows the title)\n${editor.deck.meta.title}`} onClick={() => setEditing(true)}>{editor.deck.meta.title}</button>
  );
}

/** A button of the column of blocks. */
function Block({ icon, label, aria, tip, on, onClick }: {
  icon: IconName; label: string; aria: string; tip?: string; on?: boolean; onClick: () => void;
}) {
  return (
    <button class={`look-tab od-block-btn${on ? " on" : ""}`} aria-label={aria} aria-pressed={on === undefined ? undefined : on}
      data-tip={tip} onClick={onClick}>
      <Icon name={icon} size={20} /><span>{label}</span>
    </button>
  );
}

type Panel = "design" | "layers" | "history";

export function DeckView({ name }: { name: string }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [panel, setPanel] = useState<Panel>("design");
  const [library, setLibrary] = useState(false);
  const [htmlOpen, setHtmlOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [reloads, setReloads] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setEditor(null); // never show (or paste into) the previous deck while this one loads
    openEditor(name).then((ed) => {
      setEditor(ed);
      document.title = `${ed.deck.meta.title} · opendeck`;
      window.opendeckFlush = async () => { await ed.save(); return ed.saveState.value === "saved"; };
    }).catch((e) => {
      // renamed in another window: follow it to its new name
      if (e.moved) location.replace(`#/deck/${encodeURIComponent(e.moved)}`);
      else setError(String(e.message ?? e));
    });
    return () => { window.opendeckFlush = undefined; };
  }, [name, reloads]);

  useEffect(() => {
    if (!editor) return;
    const onKey = (e: KeyboardEvent) => {
      if (exporting || library || htmlOpen) return;
      if (e.altKey && e.shiftKey && e.code === "KeyH") { editor.flushText?.(); setHtmlOpen(true); e.preventDefault(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") { setPanel((p) => (p === "layers" ? "design" : "layers")); e.preventDefault(); return; }
      if (!editor.selection.value.length && !(e.target as HTMLElement).closest("input, textarea, [contenteditable=true]")) {
        const ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && e.key.toLowerCase() === "d") { slideOp("dup"); e.preventDefault(); return; }
        if (ctrl && (e.key === "Backspace" || e.key === "Delete")) { slideOp("del"); e.preventDefault(); return; }
        // nothing selected: Delete removes the current slide (undo brings it back)
        if (!ctrl && !e.altKey && e.key === "Delete") { slideOp("del"); e.preventDefault(); return; }
      }
      if (handleKey(editor, e, editor.doc.value.slides.length)) e.preventDefault();
    };
    const onHide = () => void editor.save();
    const typing = (e: Event) => !!(e.target as HTMLElement).closest?.("input, textarea, [contenteditable=true]");
    const pasteHandler = (e: ClipboardEvent) => {
      if (typing(e)) return;
      e.preventDefault();
      const data = e.clipboardData;
      void onPaste(editor, data).then((done) => {
        if (done) return;
        const files = mediaFiles(data);
        if (files.length) void insertMedia(editor, files, editor.deck.meta.width / 2, editor.deck.meta.height / 2);
      });
    };
    const copyHandler = (cut: boolean) => (e: ClipboardEvent) => {
      if (typing(e)) return;
      if (onCopy(editor, e, cut)) e.preventDefault();
    };
    const onCopyEv = copyHandler(false), onCutEv = copyHandler(true);
    addEventListener("paste", pasteHandler);
    document.body.dataset.odEditor = editor.name; // listeners attached: the editor is ready
    addEventListener("copy", onCopyEv);
    addEventListener("cut", onCutEv);
    addEventListener("keydown", onKey);
    addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("pagehide", onHide);
      delete document.body.dataset.odEditor;
      removeEventListener("paste", pasteHandler);
      removeEventListener("copy", onCopyEv);
      removeEventListener("cut", onCutEv);
      document.removeEventListener("visibilitychange", onHide);
      void editor.save();
    };
  }, [editor, exporting, library, htmlOpen]);

  const current = editor?.current.value ?? 0;
  useEffect(() => {
    listRef.current?.querySelector(".od-slide-thumb.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);

  const insert = (make: (s: Slide) => Block) => {
    if (!editor) return;
    let id = "";
    editor.tool.value = null;
    editor.edit("Insert", (doc) => {
      const s = doc.slides[editor.current.value];
      const b = make(s);
      s.items.push({ kind: "block", block: b });
      s.dirty = true;
      id = b.id;
    });
    editor.selection.value = [id];
  };
  const slideOp = (op: "add" | "dup" | "del") => {
    if (!editor) return;
    editor.flushText?.();
    const cur = editor.current.value;
    let next = cur;
    editor.edit(op === "add" ? "New slide" : op === "dup" ? "Duplicate slide" : "Delete slide", (doc) => {
      if (op === "add") next = addSlide(doc, cur);
      else if (op === "dup") next = duplicateSlide(doc, cur);
      else { removeSlide(doc, cur); next = Math.min(cur, doc.slides.length - 1); }
    });
    editor.current.value = next;
    editor.selection.value = [];
  };
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  // the gap the dragged slide goes into: 0 = before the first slide, n = after the last
  const [dragOver, setDragOver] = useState<number | null>(null);
  const gapAt = (e: DragEvent, i: number) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return e.clientX > r.left + r.width / 2 ? i + 1 : i;
  };
  const dropSlide = (gap: number) => {
    setDragOver(null);
    if (!editor || dragFrom === null) return;
    const from = dragFrom, to = gap > from ? gap - 1 : gap;
    setDragFrom(null);
    if (to === from) return;
    editor.edit("Move slide", (doc) => moveSlide(doc, from, to));
    editor.current.value = to;
  };
  // no bar on the gaps either side of the dragged slide: dropping there changes nothing
  const showGap = dragOver !== null && dragFrom !== null && dragOver !== dragFrom && dragOver !== dragFrom + 1;

  const pickMedia = (accept: string) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = true;
    input.onchange = () => editor && void insertMedia(editor, [...(input.files ?? [])], editor.deck.meta.width / 2, editor.deck.meta.height / 2);
    input.click();
  };

  const back = <a class="look-tool" href="#/" data-tip="All decks" aria-label="All decks"><Icon name="back" size={20} /></a>;
  if (error) {
    return (
      <div class="look-document od-home">
        <header class="look look-bar"><img class="od-logo" src="/favicon.svg" alt="" />{back}</header>
        <main class="look-desk od-home-body">
          <ul class="look-trouble">
            <li><Icon name="warning" size={22} /><div>This deck did not open.<small>{error}</small></div>
              <a class="look-button" href="#/">Back to all decks</a></li>
          </ul>
        </main>
      </div>
    );
  }
  if (!editor) {
    return (
      <div class="look-document od-editor od-loading" aria-busy="true">
        <header class="look look-bar"><img class="od-logo" src="/favicon.svg" alt="" />{back}<span class="look-muted">Opening…</span></header>
        <div class="od-body">
          <aside class="look od-palette-col" />
          <main class="od-center"><div class="od-skel od-skel-canvas" /></main>
          <section class="od-strip">{[0, 1, 2, 3, 4].map((i) => <div key={i} class="od-skel od-skel-slide" />)}</section>
          <aside class="look od-side" />
        </div>
      </div>
    );
  }
  const slides = editor.doc.value.slides;
  const state = editor.saveState.value;
  const tool = editor.tool.value;
  const setTool = (t: "line" | "arrow" | "pen") => (editor.tool.value = tool === t ? null : t);
  const zoom = editor.zoom.value;
  const trash = async () => {
    if (!await ask({ title: `Move “${editor.deck.meta.title}” to the trash?`, ok: "Move to trash", danger: true,
      body: "It goes to the .trash folder of your decks and can be moved back by hand." })) return;
    await editor.save(true);
    const r = await fetch(`/api/decks/${encodeURIComponent(name)}`, { method: "DELETE", headers: { "X-Opendeck": "1" } });
    if (r.ok) location.hash = "#/"; else await tell({ title: "The deck was not moved to the trash", body: (await r.json()).error });
  };


  return (
    <div class="look-document od-editor">
      <header class="look look-bar od-bar" aria-label="Deck">
        <img class="od-logo" src="/favicon.svg" alt="" />
        {back}
        <DeckTitle editor={editor} name={name} editing={renaming} setEditing={setRenaming} onRenamed={(to) => {
          // the page changed on disk (new title, new etag): reopen it, under its new name if it has one
          if (to === name) setReloads((n) => n + 1);
          else location.replace(`#/deck/${encodeURIComponent(to)}`);
        }} />
        <span class={`look-muted od-save-text od-save-${state}`} role="status">{SAVE_LABEL[state]}</span>
        <div class="look-tabs">
          <button class="look-tab" data-tip="Images from all your decks" onClick={() => setLibrary(true)}>Media</button>
          <button class="look-tab" data-tip="Edit the slide's HTML (Alt+Shift+H)"
            onClick={() => { editor.flushText?.(); setHtmlOpen(true); }}>HTML</button>
          <button class="look-tab" data-tip="Keep the deck as it is now in its history (Ctrl+S)"
            onClick={() => void editor.save(true)}>Record a version</button>
        </div>
        <div class="look-actions">
          <IconButton icon="undo" label="Undo" tip="Undo (Ctrl+Z)" onClick={() => editor.undo()} />
          <IconButton icon="redo" label="Redo" tip="Redo (Ctrl+Y)" onClick={() => editor.redo()} />
          <a class="look-button" href={`/view/${encodeURIComponent(name)}/#/${current}`} target="_blank"
            data-tip="Preview in the browser, from this slide">Show</a>
          <button class="look-button main" data-tip="Export as PDF or HTML"
            onClick={async () => { await editor.save(); setExporting(true); }}>Export</button>
          <Menu label="More" items={[
            { label: themeLabel(), run: toggleTheme },
            { label: "Rename the deck", run: () => setRenaming(true) },
            { label: "Show the folder", run: () => void api.health().then((h) => api.reveal(`${h.decks_root}/${name}`)) },
            { label: "Move to the trash…", danger: true, run: () => void trash() },
          ]} />
        </div>
      </header>

      <div class="od-body">
        <aside class="look od-palette-col" aria-label="Insert">
          <div class="od-blocks" role="group" aria-label="Insert">
            <Block icon="text" label="Text" aria="Add text" onClick={() => { insert((s) => textBlock(s, 212, 250)); editor.pendingEdit.value = editor.selection.value[0]; }} />
            <Block icon="code" label="Code" aria="Add code" tip="Double-click to type"
              onClick={() => { insert((s) => codeBlock(s, 192, 150, lastCodeLanguage())); editor.pendingEdit.value = editor.selection.value[0]; }} />
            <Block icon="sigma" label="Maths" aria="Add maths" onClick={() => insert((s) => mathBlock(s, 412, 240))} />
            <Block icon="image" label="Image" aria="Add image" tip="Or drop / paste one on the slide" onClick={() => pickMedia("image/*")} />
            <Block icon="video" label="Video" aria="Add video" tip="WebM or MP4; or drop one on the slide" onClick={() => pickMedia("video/webm,video/mp4,.webm,.mp4")} />
            <Block icon="shape" label="Shape" aria="Add shape" onClick={() => insert((s) => shapeBlock(s, 412, 228))} />
          </div>
          <div class="od-blocks od-blocks-draw" role="group" aria-label="Draw">
            <Block icon="pen" label="Pen" aria="Draw freehand" tip="P, Esc to stop" on={tool === "pen"} onClick={() => setTool("pen")} />
            <Block icon="line" label="Line" aria="Draw a line" tip="L, then drag" on={tool === "line"} onClick={() => setTool("line")} />
            <Block icon="arrow" label="Arrow" aria="Draw an arrow" tip="A, then drag" on={tool === "arrow"} onClick={() => setTool("arrow")} />
          </div>
        </aside>

        <main class="od-center">
          {(state === "conflict" || state === "error") && (
            <ul class="look-trouble od-trouble" role="alert">
              <li><Icon name="warning" size={22} />
                <div>{state === "conflict" ? "This deck was changed elsewhere." : "The last changes are not saved."}
                  {editor.message.value && <small>{editor.message.value}</small>}</div>
                {state === "conflict"
                  ? <button class="look-button" onClick={() => setReloads((n) => n + 1)}>Reload the deck</button>
                  : <button class="look-button" onClick={() => void editor.save()}>Retry</button>}
              </li>
            </ul>
          )}
          {slides.length > 0 && (
            <Canvas editor={editor}>
              <label class="od-check" data-tip="Snap to the other blocks and to the slide (hold Alt while dragging to move freely)">
                <input class="look-check" type="checkbox" aria-label="Snap to alignment guides" checked={snapGuides.value} onChange={toggleSnapGuides} />Snap
              </label>
              <span class="look-muted od-status">Slide {current + 1} of {slides.length}</span>
              <div class="od-zoom" role="group" aria-label="Zoom">
                <IconButton icon="minus" label="Zoom out" tip="Zoom out (−)" size={18} onClick={() => (editor.zoom.value = Math.max(0.25, zoom / 1.25))} />
                <button class="look-tab od-zoom-val" data-tip="Fit to the window (0)" onClick={() => (editor.zoom.value = 1)}>{Math.round(zoom * 100)} %</button>
                <IconButton icon="plus" label="Zoom in" tip="Zoom in (+)" size={18} onClick={() => (editor.zoom.value = Math.min(4, zoom * 1.25))} />
              </div>
            </Canvas>
          )}
        </main>

        <section class="od-strip" aria-label="Slides">
          <div class="look od-strip-actions">
            <button class="look-link" aria-label="New slide" data-tip="New slide after this one" onClick={() => slideOp("add")}>New</button>
            <button class="look-link" aria-label="Duplicate slide" data-tip="Duplicate this slide (Ctrl+D)" onClick={() => slideOp("dup")}>Duplicate</button>
            <button class="look-link" aria-label="Delete slide" data-tip="Delete this slide (Delete, with no block selected)" disabled={slides.length < 2} onClick={() => slideOp("del")}>Delete</button>
          </div>
          <div class="od-slide-list" ref={listRef}
            onWheel={(e) => { if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); } }}>
            {slides.map((s, i) => (
              <div key={s.id || i} draggable
                class={`od-slide-slot${showGap && dragOver === i ? " drop" : ""}${showGap && dragOver === i + 1 && i === slides.length - 1 ? " drop-after" : ""}`}
                onDragStart={() => setDragFrom(i)} onDragEnd={() => { setDragFrom(null); setDragOver(null); }}
                onDragOver={(e) => { if (dragFrom !== null) { e.preventDefault(); setDragOver(gapAt(e, i)); } }}
                onDrop={(e) => { e.preventDefault(); dropSlide(gapAt(e, i)); }}>
                <SlideThumb html={slideHtml(s)} deck={editor.deck} n={i + 1} active={i === current}
                  onClick={() => { editor.flushText?.(); editor.current.value = i; editor.selection.value = []; }} />
              </div>
            ))}
            <button class="look-tool od-slide-add" aria-label="New slide at the end" title="New slide at the end"
              onClick={() => { editor.current.value = slides.length - 1; slideOp("add"); }}>
              <Icon name="plus" size={20} /></button>
          </div>
        </section>

        <aside class="look od-side" aria-label="Settings">
          <div class="look-tabs" role="tablist">
            {(["design", "layers", "history"] as Panel[]).map((p) => (
              <button role="tab" aria-selected={panel === p} aria-label={p[0].toUpperCase() + p.slice(1)}
                class={`look-tab${panel === p ? " on" : ""}`} onClick={() => setPanel(p)}>
                {p === "design" ? "Design" : p === "layers" ? "Layers" : "History"}
              </button>
            ))}
          </div>
          <div class="od-side-body">
            {panel === "design" && <Inspector editor={editor} onEditHtml={() => { editor.flushText?.(); setHtmlOpen(true); }} />}
            {panel === "layers" && <Layers editor={editor} />}
            {panel === "history" && <History editor={editor} onRestored={() => { setPanel("design"); setReloads((n) => n + 1); }} />}
          </div>
        </aside>
      </div>
      {htmlOpen && <SlideHtml editor={editor} onClose={() => setHtmlOpen(false)} />}
      {library && <Library editor={editor} onClose={() => setLibrary(false)} />}
      {exporting && <ExportDialog deck={editor.deck} onClose={() => setExporting(false)} />}
    </div>
  );
}
