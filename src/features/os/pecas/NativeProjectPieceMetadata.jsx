import { useEffect, useRef, useState } from "react";
import { BaseModal } from "@/components/shared/BaseModal";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

const activeStatuses = new Set(["briefing", "roteiro", "producao", "revisao_interna"]);
const invoke = (operation, empresaId, id, extra = {}) =>
  invokeNextOSBackendFunction("nextosAuthorizedData", { operation, empresaId, id, ...extra });

export function canOpenNativePieceMetadata(piece) {
  return Boolean(piece?.projeto_id && !piece?.ciclo_mensal_id && piece?.arquivado === false &&
    piece?.publicado === false && activeStatuses.has(piece.status_da_peca));
}

function verifiedSnapshot(result, id) {
  if (result?.record?.id !== id || typeof result.record.tema_titulo !== "string" ||
      typeof result.record.legenda_pronta !== "string" || typeof result.revision !== "string" ||
      !/^[1-9][0-9]{0,18}$/.test(result.revision)) {
    throw new Error("UNCONFIRMED_PIECE_METADATA");
  }
  return result;
}

export function NativeProjectPieceMetadata({ empresaId, pieceId, cycleId, onClose, onSaved }) {
  const [record, setRecord] = useState(null);
  const [draft, setDraft] = useState({ tema_titulo: "", legenda_pronta: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [message, setMessage] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const request = useRef(null);
  const mounted = useRef(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let current = true;
    mounted.current = true;
    void invoke("get_project_piece_metadata", empresaId, pieceId, cycleId ? { cycleId } : {})
      .then((response) => {
        if (!current) return;
        const result = verifiedSnapshot(response, pieceId);
        setRecord(result);
        setDraft({ tema_titulo: result.record.tema_titulo, legenda_pronta: result.record.legenda_pronta });
      })
      .catch(() => {
        if (current) setMessage("A edição de tema e legenda não está disponível para este entregável.");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; mounted.current = false; };
  }, [empresaId, pieceId, cycleId, loadAttempt]);

  const changes = Object.fromEntries(Object.entries(draft).filter(([name, value]) => record && record.record[name] !== value));
  const refresh = () => {
    setRecord(null);
    setLoading(true);
    setStale(false);
    setMessage("");
    request.current = null;
    setLoadAttempt((value) => value + 1);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (!record || stale || inFlight.current || !Object.keys(changes).length) return;
    inFlight.current = true;
    setSaving(true);
    setMessage("");
    try {
      const signature = JSON.stringify([empresaId, pieceId, cycleId, record.revision, changes]);
      if (request.current?.signature !== signature) request.current = { signature, id: globalThis.crypto.randomUUID() };
      const result = verifiedSnapshot(await invoke("update_project_piece_metadata", empresaId, pieceId, {
        ...(cycleId ? { cycleId } : {}), commandId: request.current.id, expectedRevision: record.revision, data: changes,
      }), pieceId);
      if (result.auditRecorded !== true) throw new Error("UNCONFIRMED_PIECE_METADATA");
      if (mounted.current) onSaved(result.record);
    } catch (error) {
      if (!mounted.current) return;
      if (error?.code === "PIECE_REVISION_CHANGED") {
        setStale(true);
        setMessage("O entregável mudou enquanto você editava. Recarregue os dados antes de salvar novamente.");
      } else {
        setMessage("Não foi possível confirmar o salvamento. Tente novamente sem alterar o texto para verificar o mesmo envio.");
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  return (
    <BaseModal open onOpenChange={(open) => { if (!open && !inFlight.current) onClose(); }}
      title="Editar tema e legenda"
      description="Somente o texto deste entregável de projeto. Arquivos, progresso e status não serão alterados.">
      {loading ? <p role="status" className="text-sm text-muted-foreground">Carregando do servidor…</p> : null}
      {message ? <p role="alert" className="mt-3 text-sm text-foreground">{message}</p> : null}
      {(!record && !loading) || stale ? <button type="button" onClick={refresh} className="mt-3 rounded-lg border border-border px-3 py-2 text-sm">Recarregar dados</button> : null}
      {record ? (
        <form onSubmit={submit} className="mt-4 space-y-3">
          <label className="block text-sm">Tema / título
            <input value={draft.tema_titulo} maxLength={240} disabled={saving} onChange={(event) => setDraft((prev) => ({ ...prev, tema_titulo: event.target.value }))}
              className="mt-1 block w-full rounded-lg border border-border bg-background p-2 text-foreground" />
          </label>
          <label className="block text-sm">Legenda
            <textarea value={draft.legenda_pronta} maxLength={16000} rows={5} disabled={saving} onChange={(event) => setDraft((prev) => ({ ...prev, legenda_pronta: event.target.value }))}
              className="mt-1 block w-full rounded-lg border border-border bg-background p-2 text-foreground" />
          </label>
          <button type="submit" disabled={saving || stale || !Object.keys(changes).length}
            className="rounded-lg border border-next-pink/35 bg-next-pink/10 px-4 py-2 text-sm font-bold text-foreground disabled:opacity-50">
            {saving ? "Confirmando no servidor…" : "Salvar tema e legenda"}
          </button>
        </form>
      ) : null}
    </BaseModal>
  );
}
