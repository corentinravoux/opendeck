// History tab: versions of the deck recorded in the history mirror. View one in a tab, or restore it.
import { useEffect, useState } from "preact/hooks";
import type { Editor } from "./store";
import { Note, ask } from "../app/ui";

interface Version { rev: string; date: string; message: string }

// English dates, as the rest of the app (not the system locale)
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function describe(message: string, deck: string): string {
  const m = message.startsWith(`${deck}: `) ? message.slice(deck.length + 2) : message;
  if (m === "edit") return "Saved";
  if (m === "version") return "Version (Ctrl+S)";
  if (m === "new deck") return "New deck";
  if (m === "publish") return "Published";
  if (m === "rename" || m.endsWith(": rename")) return "Renamed";
  if (m.startsWith("copy of ")) return `Copy of ${m.slice(8)}`;
  if (m === "import from slides.com") return "Imported from slides.com";
  if (m.startsWith("restored ")) return `Restored version ${m.slice(9)}`;
  if (m.startsWith("before restoring ")) return "Before a restore";
  if (m === "before re-import") return "Before re-importing";
  return m;
}

export function History({ editor, onRestored }: { editor: Editor; onRestored: () => void }) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState("");
  const load = async () => {
    await editor.save(true);
    const r = await fetch(`/api/decks/${encodeURIComponent(editor.name)}/history`);
    if (r.ok) setVersions(await r.json()); else setError((await r.json()).error ?? r.statusText);
  };
  useEffect(() => { void load(); }, [editor]);

  const restore = async (v: Version) => {
    if (!await ask({ title: "Restore this version?", ok: "Restore",
      body: `The deck goes back to ${day(v.date)}, ${time(v.date)}. The current state stays in the history, so you can come back to it.` })) return;
    const r = await fetch(`/api/decks/${encodeURIComponent(editor.name)}/history/${v.rev}/restore`, {
      method: "POST", headers: { "X-Opendeck": "1" } });
    if (r.ok) onRestored(); else setError((await r.json()).error ?? r.statusText);
  };

  let lastDay = "";
  return (
    <div class="od-history" aria-label="History">
      <p class="look-muted">Each version is a saved state of the deck. Ctrl+S records one.</p>
      {error && <Note bad text={error} />}
      {!versions && !error && <p class="look-muted" aria-busy="true">Reading the history…</p>}
      {versions?.length === 0 && <p>No version recorded yet.</p>}
      <ol class="od-timeline">
        {versions?.map((v, i) => {
          const d = day(v.date);
          const head = d !== lastDay;
          lastDay = d;
          return (
            <li key={v.rev}>
              {head && <h5>{d}</h5>}
              <div class="od-version">
                <span class="look-muted">{time(v.date)}</span>
                <span class="od-version-what" title={describe(v.message, editor.name)}>{describe(v.message, editor.name)}</span>
                {i === 0 && <span class="look-muted od-version-now">now</span>}
                <span class="od-version-do">
                  <a class="look-link" href={`/history/${encodeURIComponent(editor.name)}/${v.rev}/`} target="_blank" title="Open this version in the browser"
                    aria-label="View this version">View</a>
                  {i > 0 && <button class="look-link" onClick={() => restore(v)}>Restore</button>}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
