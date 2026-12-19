import { useEffect, useRef, useState } from "react";
import { BaseModal } from "@/components/shared/BaseModal";
import { FormField, formControlClassName } from "@/components/shared/FormField";
import { authorizedDataService } from "@/services/access/access.service";
import { getOperationalAccessScope } from "@/services/access/operational-cache";

const fields = { especificacao: "Especificação", resumo_comercial: "Observação" };
const maximum = { especificacao: 300, resumo_comercial: 2000 };
const empty = { especificacao: "", resumo_comercial: "" };

export function canOpenNativeCatalogDraft(item) {
  // The ordinary non-platform admin listing deliberately hides site flags.
  // The server announces a nomination only after checking the private flags.
  return Boolean(item?.tipo_item === "produto" && item.status === "rascunho" && item.arquivado === false);
}

export function NativeCatalogDraftModal({ empresaId, itemId, onClose, onSaved }) {
  const [snapshot, setSnapshot] = useState(null);
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [warning, setWarning] = useState("");
  const [reload, setReload] = useState(0);
  const accessScope = useRef(getOperationalAccessScope());
  const live = useRef(false);
  const inFlight = useRef(false);
  const attempt = useRef(null);

  useEffect(() => {
    let current = true;
    live.current = true;
    void authorizedDataService.nativeCatalogDraftMetadata({ id: itemId, empresaId, accessScope: accessScope.current })
      .then(result => {
        if (!current) return;
        setSnapshot(result);
        setForm({ especificacao: result.record.especificacao, resumo_comercial: result.record.resumo_comercial });
      }).catch(() => {
        if (current) setWarning("Este rascunho não está disponível para edição.");
      }).finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; live.current = false; };
  }, [empresaId, itemId, reload]);

  const data = Object.fromEntries(Object.keys(fields).filter(key => snapshot && snapshot.record[key] !== form[key])
    .map(key => [key, form[key]]));
  const dirty = Object.keys(data).length > 0;
  const recover = () => {
    setSnapshot(null);
    setStale(false);
    setBlocked(false);
    setLoading(true);
    setWarning("");
    attempt.current = null;
    setReload(value => value + 1);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (!snapshot || !dirty || stale || blocked || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setWarning("");
    try {
      const signature = JSON.stringify([empresaId, itemId, snapshot.revision, data]);
      if (attempt.current?.signature !== signature) attempt.current = { signature, id: globalThis.crypto.randomUUID() };
      await authorizedDataService.nativeCatalogDraftMetadata({
        id: itemId, empresaId, accessScope: accessScope.current,
        command: { id: attempt.current.id, revision: snapshot.revision, data },
      });
      if (live.current) onSaved();
    } catch (error) {
      if (!live.current) return;
      if (error?.code === "CATALOG_DRAFT_STALE") {
        setStale(true);
        setWarning("O rascunho mudou em outra sessão. Recarregue antes de editar novamente.");
      } else if (error?.code === "CATALOG_DRAFT_SCOPE_CHANGED") {
        setSnapshot(null);
        setForm(empty);
        attempt.current = null;
        setBlocked(true);
        setWarning("O acesso mudou. Feche e reabra o rascunho na empresa correta.");
      } else if (["CATALOG_DRAFT_REVIEW_REQUIRED", "CATALOG_DRAFT_NOT_READY", "RECORD_NOT_FOUND", "FORBIDDEN"].includes(error?.code)) {
        setSnapshot(null);
        setForm(empty);
        attempt.current = null;
        setBlocked(true);
        setWarning("Este rascunho não está mais disponível para edição. Feche a janela e atualize o catálogo.");
      } else {
        setWarning("O servidor não confirmou o salvamento. Tente novamente sem alterar os campos para repetir o mesmo envio.");
      }
    } finally {
      inFlight.current = false;
      if (live.current) setSaving(false);
    }
  };
  return (
    <BaseModal open onOpenChange={(open) => { if (!open && !inFlight.current) onClose(); }}
      title="Editar produto" description="Somente a especificação e a observação deste rascunho privado. Preço, custo e publicação não serão alterados.">
      {loading && <p role="status">Carregando rascunho…</p>}
      {warning && <p role="alert" className="mt-3 text-sm">{warning}</p>}
      {!blocked && (stale || !snapshot && !loading) && <button type="button" onClick={recover} className="mt-3 rounded-lg border px-3 py-2 text-sm">Recarregar rascunho</button>}
      {snapshot && <form onSubmit={submit} className="space-y-4">
        {Object.entries(fields).map(([key, label]) => (
          <FormField key={key} label={label}>
            <textarea value={form[key]} maxLength={maximum[key]} disabled={saving || stale} rows={key === "resumo_comercial" ? 3 : 2}
              onChange={event => setForm(previous => ({ ...previous, [key]: event.target.value }))} className={formControlClassName} />
          </FormField>
        ))}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm">Cancelar</button>
          <button type="submit" disabled={!dirty || saving || stale} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? "Confirmando no servidor…" : "Salvar"}
          </button>
        </div>
      </form>}
    </BaseModal>
  );
}
