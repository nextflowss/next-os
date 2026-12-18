import { useEffect, useRef, useState } from "react";
import { BaseModal } from "@/components/shared/BaseModal";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

const validId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(value);
const statusLabels = Object.freeze({
  planejamento: "Planejamento",
  em_andamento: "Em andamento",
  revisao: "Revisão",
  aprovacao: "Aprovação",
  concluido: "Concluído",
  atrasado: "Atrasado",
  cancelado: "Cancelado",
});
const healthLabels = Object.freeze({ otimo: "Ótima", bom: "Boa", atencao: "Atenção", critico: "Crítica" });
const asText = (value, values) => typeof value === "string" && Object.hasOwn(values, value) ? values[value] : "Não registrado";
const percentage = (value) => Number.isFinite(value) && value >= 0 && value <= 100 ? value + "%" : "Não registrado";
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? String(value) : "–";

export function canOpenNativeCyclePreview({ cycle, empresaId, profile, canPerform }) {
  if (!validId(empresaId) || !validId(cycle?.id) || cycle.arquivado !== false || profile?.empresa_id !== empresaId ||
      (cycle.empresa_id && cycle.empresa_id !== empresaId) ||
      !canPerform("update", "Tarefa") || !canPerform("update", "CicloMensal")) return false;
  if (profile.papel === "admin") return true;
  return profile.papel === "producao" && validId(profile.id) &&
    (cycle.responsavel_id === profile.id ||
     (Array.isArray(cycle.responsaveis_ids) && cycle.responsaveis_ids.includes(profile.id)));
}

export function NativeCycleProgressPreview({ empresaId, cycleId, onClose, onSaved,
  enableCycleConfirmation = import.meta.env.VITE_NEXTOS_CYCLE_CONFIRMATION_QA === "true" }) {
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState(false);
  const [intent, setIntent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const inFlight = useRef(false);
  const run = (operation, data = {}) => invokeNextOSBackendFunction("nextosAuthorizedData", {
    operation, empresaId, cycleId, ...data,
  });
  async function review() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const plan = await run("review_cycle_reconciliation");
      if (plan?.reviewOnly !== true || plan.cycleId !== cycleId ||
          !/^[1-9][0-9]{0,18}$/.test(plan.expectedRevision ?? "") ||
          !/^[a-f0-9]{64}$/.test(plan.confirmedPlan ?? "") ||
          percentage(plan.fromPercent) === "Não registrado" || percentage(plan.toPercent) === "Não registrado") throw Error("Unconfirmed review");
      if (!plan.changedCycle && !plan.piecesChanged) {
        setFeedback({ ok: true, text: "O ciclo já está atualizado. Nada foi salvo." });
        return;
      }
      setIntent({ plan, commandId: crypto.randomUUID() });
    } catch (error) {
      setFeedback({ ok: false, text: error?.code === "CYCLE_CURRENT_WINDOW_REQUIRED"
        ? "O recálculo só pode ser salvo durante a vigência do ciclo e do contrato."
        : "Este ciclo não pode ser salvo automaticamente. A prévia continua disponível." });
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  async function save() {
    if (!intent || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFeedback(null);
    const { plan, commandId } = intent;
    try {
      const ack = await run("save_cycle_reconciliation", { commandId,
        confirmedPlan: plan.confirmedPlan, expectedRevision: plan.expectedRevision });
      if (ack?.auditRecorded !== true || ack.cycleId !== cycleId || ack.toPercent !== plan.toPercent ||
          !/^[1-9][0-9]{0,18}$/.test(ack.revision ?? "")) throw Error("Unconfirmed save");
      setIntent(null);
      setFeedback({ ok: true, text: "Recálculo salvo." });
      try {
        const fresh = await invokeNextOSBackendFunction("nextosAuthorizedData", {
          operation: "preview_cycle_progress", empresaId, id: cycleId,
        });
        if (fresh?.previewOnly !== true || fresh.cycleId !== cycleId || !fresh.persisted || !fresh.calculated) throw Error("Unconfirmed refresh");
        setResult(fresh);
      } catch {
        setResult(null);
        setFailed(true);
        setFeedback({ ok: true, text: "Recálculo salvo. Feche e reabra para consultar o valor atual." });
      }
      if (onSaved) void Promise.resolve().then(onSaved).catch(() => {});
    } catch (error) {
      if (error?.code === "CYCLE_CURRENT_WINDOW_REQUIRED") {
        setIntent(null);
        setFeedback({ ok: false, text: "O ciclo ou contrato saiu da vigência. Nenhuma alteração foi gravada." });
      } else if (["CYCLE_REVISION_CHANGED", "CYCLE_REVIEW_CHANGED"].includes(error?.code)) {
        setIntent(null);
        setFeedback({ ok: false, text: "O ciclo mudou. Confira um novo recálculo antes de salvar." });
      } else {
        setFeedback({ ok: false, text: "Não foi possível confirmar o salvamento. Você pode repetir o mesmo envio." });
      }
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  useEffect(() => {
    let current = true;
    void invokeNextOSBackendFunction("nextosAuthorizedData", {
      operation: "preview_cycle_progress", empresaId, id: cycleId,
    }).then((data) => {
      if (!current) return;
      if (data?.previewOnly !== true || data.cycleId !== cycleId || !data.persisted || !data.calculated) {
        setFailed(true);
        return;
      }
      setResult(data);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [empresaId, cycleId]);

  return (
    <BaseModal open onOpenChange={(open) => { if (!open && !inFlight.current) onClose(); }}
      title="Prévia de progresso do ciclo"
      description={enableCycleConfirmation ? "A prévia não grava nada. Confira as mudanças antes de confirmar." : "Somente consulta. Não altera nenhum registro, status ou custo."}>
      {failed ? <p role="alert" className="mt-4 text-sm text-foreground">Prévia indisponível para este ciclo. O andamento registrado continua como estava.</p> : null}
      {!result && !failed ? <p role="status" className="mt-4 text-sm text-muted-foreground">Calculando a prévia…</p> : null}
      {result ? (
        <div className="mt-4 space-y-4 text-sm">
          <div className="grid gap-2 sm:grid-cols-2">
            <section className="rounded-lg border border-border p-3" aria-label="Dados registrados">
              <h3 className="font-semibold text-foreground">Registrado</h3>
              <p className="mt-2 font-semibold">{percentage(result.persisted.percentual)}</p>
              <p>Status: {asText(result.persisted.status, statusLabels)}</p>
              <p>Tarefas: {count(result.persisted.completedTasks)} de {count(result.persisted.totalTasks)}</p>
              <p>Saúde: {asText(result.persisted.health, healthLabels)}</p>
            </section>
            <section className="rounded-lg border border-border p-3" aria-label="Dados calculados">
              <h3 className="font-semibold text-foreground">Calculado agora</h3>
              <p className="mt-2 font-semibold">{percentage(result.calculated.percentual)}</p>
              <p>Status sugerido: {asText(result.calculated.automaticStatus, statusLabels)}</p>
              <p>Tarefas: {count(result.calculated.completedTasks)} de {count(result.calculated.totalTasks)}</p>
              <p>Saúde: {asText(result.calculated.health, healthLabels)}</p>
            </section>
          </div>
          {result.persisted.statusOverride === true ? (
            <p className="text-muted-foreground">O ajuste manual de status continua valendo. A sugestão não substitui o status registrado.</p>
          ) : null}
        </div>
      ) : null}
      {enableCycleConfirmation && result ? (
        <div className="mt-4 space-y-2">
          {intent ? (
            <>
              <p>Progresso a salvar: {percentage(intent.plan.fromPercent)} → {percentage(intent.plan.toPercent)}.</p>
              <p>Peças com alterações: {count(intent.plan.piecesChanged)}.</p>
              <button type="button" disabled={busy} onClick={() => void save()} className="rounded-lg bg-primary px-4 py-2 text-primary-foreground">Confirmar e salvar</button>
              <button type="button" disabled={busy} onClick={() => { setIntent(null); setFeedback(null); }} className="ml-2 px-4 py-2">Cancelar</button>
            </>
          ) : (
            <button type="button" disabled={busy || feedback?.text === "Recálculo salvo."} onClick={() => void review()} className="rounded-lg border px-4 py-2">Revisar recálculo</button>
          )}
        </div>
      ) : null}
      {busy ? <p role="status" className="mt-2 text-sm">Processando…</p> : null}
      {feedback ? <p role={feedback.ok ? "status" : "alert"} className="mt-2 text-sm">{feedback.text}</p> : null}
      <button type="button" disabled={busy} onClick={onClose} className="mt-4 rounded-lg border border-border px-4 py-2 text-sm font-semibold">
        Fechar prévia
      </button>
    </BaseModal>
  );
}
