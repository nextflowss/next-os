import { useEffect, useRef, useState } from "react";

async function invoke(operation, empresaId, id, extra = {}) {
  const response = await fetch("/api/v1/native/authorized-data", {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operation, empresaId, id, ...extra }),
  });
  const payload = await response.json();
  if (!response.ok) throw Object.assign(new Error("CONTRACT_NOTE_REQUEST_FAILED"), { code: payload?.code });
  return payload;
}
function check(result, id) {
  if (result?.record?.id !== id || typeof result.record.observacoes !== "string" ||
      typeof result.revision !== "string" || !/^[1-9][0-9]{0,18}$/.test(result.revision)) {
    throw new Error("UNCONFIRMED_CONTRACT_NOTE");
  }
  return result;
}

export function NativeContractNote({ empresaId, id, onSaved, savingRef }) {
  const [snapshot, setSnapshot] = useState(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [message, setMessage] = useState("");
  const [refresh, setRefresh] = useState(0);
  const request = useRef(null);
  const mounted = useRef(false);
  useEffect(() => {
    let current = true;
    mounted.current = true;
    void invoke("get_contract_internal_note", empresaId, id).then((response) => {
      if (!current) return;
      const data = check(response, id);
      setSnapshot(data);
      setDraft(data.record.observacoes);
    }).catch(() => { /* Closed by default, no editing controls on denial. */ });
    return () => { current = false; mounted.current = false; };
  }, [empresaId, id, refresh]);

  if (!snapshot) return null;
  const save = async () => {
    if (savingRef.current || stale || draft === snapshot.record.observacoes) return;
    savingRef.current = true;
    setBusy(true);
    setMessage("");
    try {
      const signature = JSON.stringify([empresaId, id, snapshot.revision, draft]);
      if (request.current?.signature !== signature) request.current = { signature, id: globalThis.crypto.randomUUID() };
      const result = check(await invoke("update_contract_internal_note", empresaId, id, {
        commandId: request.current.id, expectedRevision: snapshot.revision, note: draft,
      }), id);
      if (result.auditRecorded !== true) throw new Error("UNCONFIRMED_CONTRACT_NOTE");
      if (!mounted.current) return;
      request.current = null;
      setSnapshot(result);
      setDraft(result.record.observacoes);
      setMessage("Observações salvas.");
      onSaved(result.record.observacoes);
    } catch (error) {
      if (!mounted.current) return;
      if (error?.code === "CONTRACT_NOTE_REVISION_CHANGED") {
        setStale(true);
        setMessage("Outro usuário alterou o contrato. Recarregue antes de editar novamente.");
      } else {
        setMessage("Não foi possível confirmar o salvamento. Tente novamente sem alterar o texto.");
      }
    } finally {
      savingRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return <section className="space-y-2 rounded-lg border border-border bg-secondary/30 p-3">
    <label className="block text-sm font-medium" htmlFor="native-contract-internal-note">Observações internas</label>
    <p className="text-xs text-muted-foreground">Não altera valores, cláusulas, cobrança nem envio de documentos.</p>
    <textarea id="native-contract-internal-note" value={draft} maxLength={16000} rows={3}
      disabled={busy || stale} onChange={(event) => setDraft(event.target.value)}
      className="block w-full rounded-lg border border-border bg-background p-2 text-sm" />
    {message ? <p role="status" className="text-xs">{message}</p> : null}
    {stale ? <button type="button" className="os-toolbar-primary" onClick={() => {
      setSnapshot(null); setStale(false); setMessage(""); request.current = null; setRefresh((value) => value + 1);
    }}>Recarregar observações</button> :
      <button type="button" className="os-toolbar-primary" disabled={busy || draft === snapshot.record.observacoes}
        onClick={() => { void save(); }}>{busy ? "Confirmando…" : "Salvar observações"}</button>}
  </section>;
}
