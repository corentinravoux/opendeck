// Export a deck as PDF or HTML into any folder (not the decks folder), chosen with the native
// folder dialog, which opens in the export root by default. Destinations used before are offered first ("Export again").
import { useEffect, useState } from "preact/hooks";
import { api, type Deck, type RememberedExport } from "./api";
import { Modal, ModalHead, Note } from "./ui";

type Kind = "pdf" | "html" | "zip" | "single";

const KINDS: Record<Kind, { label: string; note: string }> = {
  pdf: { label: "PDF", note: "One page per slide" },
  html: { label: "HTML folder", note: "Opens in any browser" },
  zip: { label: "HTML zip", note: "The folder, zipped" },
  single: { label: "Single file", note: "One .html, images inside" },
};
const kindOf = (r: RememberedExport): Kind => ((r.kind as string) === "single" ? "single" : r.kind === "pdf" ? "pdf" : r.zip ? "zip" : "html");

export function ExportDialog({ deck, onClose }: { deck: Deck; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>("pdf");
  const [dir, setDir] = useState("");
  const [name, setName] = useState(deck.name);
  const [remembered, setRemembered] = useState<RememberedExport[]>([]);
  const [root, setRoot] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ path?: string; error?: string; exists?: boolean }>({});

  useEffect(() => {
    api.exports(deck.name).then((r) => {
      setRemembered(r);
      if (r[0]) {
        setDir(r[0].dir);
        setName(r[0].name);
        setKind(kindOf(r[0]));
      }
    });
    api.health().then((h) => setRoot(h.export_root));
  }, [deck.name]);

  const choose = async () => {
    const { path } = await api.pickFolder(dir || root).catch((e) => {
      setResult({ error: String(e.message ?? e) });
      return { path: null };
    });
    if (path) setDir(path);
  };

  const run = async (overwrite = false, k = kind, d = dir, n = name) => {
    setBusy(true);
    setResult({});
    try {
      const r = await api.exportDeck(deck.name, { kind: k === "pdf" ? "pdf" : "html", dir: d, name: n, zip: k === "zip", single: k === "single", overwrite });
      setResult({ path: r.path });
      setRemembered(await api.exports(deck.name));
    } catch (e) {
      const msg = String((e as Error).message ?? e);
      setResult({ error: msg, exists: msg.includes("already exists") });
    } finally {
      setBusy(false);
    }
  };

  // a path inside the export root is shown from there, any other in full; a long one keeps its last folders
  const rel = (p: string) => {
    const r = root && p.startsWith(root) ? p.slice(root.length).replace(/^\//, "") || "." : p;
    const parts = r.split("/");
    return r.length > 44 && parts.length > 3 ? `…/${parts.slice(-2).join("/")}` : r;
  };

  return (
    <Modal label="Export" onClose={onClose} busy={busy} class="od-export">
      <ModalHead title="Export" sub={deck.meta.title} />
      {remembered.length > 0 && (
        <section class="od-again">
          <h3>Export again</h3>
          {remembered.slice(0, 4).map((r) => (
            <button class="look-menu od-again-btn" disabled={busy} onClick={() => run(true, kindOf(r), r.dir, r.name)} title={`${r.dir}/${r.name}`}>
              <span class="od-again-path"><span class="look-muted">{rel(r.dir)}/</span>{r.name}</span>
              <span class="look-muted">{KINDS[kindOf(r)].label}</span>
            </button>
          ))}
        </section>
      )}
      <section class="od-form">
        <h3>{remembered.length ? "Or choose" : "Format"}</h3>
        <div class="od-kinds" role="radiogroup" aria-label="Format">
          {(Object.keys(KINDS) as Kind[]).map((k) => (
            <label>
              <input class="look-check" type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
              <span>{KINDS[k].label}<small>{KINDS[k].note}</small></span>
            </label>
          ))}
        </div>
        <div class="od-field">
          <span>Folder</span>
          <button class="look-field od-path" onClick={choose} disabled={busy} title={dir || undefined}>
            {dir ? <span>{rel(dir)}</span> : <span class="look-muted">None yet</span>}
            <em>Choose…</em>
          </button>
        </div>
        <label class="od-field">
          <span>Name</span>
          <input class="look-field" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
      </section>
      {busy && <div class="look-gauge od-progress" role="progressbar" aria-label="Exporting"><i /></div>}
      {result.error && (
        <Note bad text={result.error}>
          {result.exists && <button class="look-button small" onClick={() => run(true)}>Overwrite</button>}
        </Note>
      )}
      {result.path && (
        <Note text={<>Exported to {rel(result.path)}</>}>
          <button class="look-link" onClick={() => api.reveal(result.path!)}>Show in the folder</button>
        </Note>
      )}
      <footer class="look-actions">
        <button class="look-button" onClick={onClose} disabled={busy}>Close</button>
        <button class="look-button main" disabled={busy || !dir || !name.trim()} onClick={() => run(false)}>
          {busy ? "Exporting…" : `Export ${KINDS[kind].label}`}
        </button>
      </footer>
    </Modal>
  );
}
