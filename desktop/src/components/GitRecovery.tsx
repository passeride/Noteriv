"use client";

import { useEffect, useState } from "react";
import type { DeletedGitFile, DeletedGitFiles } from "../../../packages/git-client/path-history";
import { confirmDialog } from "./ConfirmDialog";

export default function GitRecovery({ vaultPath, onClose, onRestored }: {
  vaultPath: string;
  onClose: () => void;
  onRestored: () => void;
}) {
  const [result, setResult] = useState<DeletedGitFiles>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let live = true;
    setResult(undefined);
    setError("");
    void window.electronAPI.gitNative<DeletedGitFiles>({ action: "deletedFiles", dir: vaultPath })
      .then(value => { if (live) setResult(value); })
      .catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [vaultPath, generation]);

  async function restore(item: DeletedGitFile) {
    if (busy) return;
    if (!await confirmDialog({ title: "Recover file?", message: item.path + " will be restored at its original path. Existing files are never overwritten.", confirmLabel: "Recover" })) return;
    setBusy(true);
    setError("");
    try {
      await window.electronAPI.gitNative({ action: "recoverFile", dir: vaultPath, path: item.path, revision: item.revision });
      setResult(previous => previous && { ...previous, files: previous.files.filter(file => file.path !== item.path) });
      onRestored();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  const items = result?.files.filter(item => item.path.toLowerCase().includes(query.toLowerCase())) ?? [];
  return <div className="trash-overlay" onClick={onClose}>
    <div className="trash-panel" role="dialog" aria-label="Recover deleted files" onClick={event => event.stopPropagation()}>
      <div className="trash-header">
        <div className="trash-header-left"><h2>Recover deleted files</h2><span className="trash-count">{result?.files.length ?? "…"}</span></div>
        <div className="trash-header-right">
          <button className="trash-action-btn" disabled={busy} onClick={() => setGeneration(n => n + 1)}>Refresh</button>
          <button className="trash-close-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>
      </div>
      <div className="trash-search"><input className="trash-search-input" placeholder="Search deleted files…" value={query} onChange={event => setQuery(event.target.value)} /></div>
      {error && <div className="trash-empty-state" role="alert">{error}</div>}
      {result?.truncated && <div className="trash-footer">History scan limit reached; results may be incomplete.</div>}
      <div className="trash-list">
        {!result && !error ? <div className="trash-empty-state">Scanning local Git history…</div> :
          result && items.length === 0 ? <div className="trash-empty-state">No matching recoverable files.</div> :
          items.map(item => <div className="trash-item" key={item.path}>
            <div className="trash-item-info">
              <div className="trash-item-name" style={{ overflowWrap: "anywhere" }}>{item.path}</div>
              <div className="trash-item-meta">{item.deletedAt ? new Date(Number(item.deletedAt) * 1000).toLocaleString() : "Missing locally"} · {item.revision.slice(0, 8)} · {Math.ceil(item.size / 1024)} KiB</div>
              <div className="trash-item-meta">{item.message}</div>
            </div>
            <button className="trash-action-btn trash-restore-btn" disabled={busy} onClick={() => void restore(item)}>Recover</button>
          </div>)}
      </div>
      <div className="trash-footer">Local branch history · original file bytes · no automatic commit or overwrite</div>
    </div>
  </div>;
}
