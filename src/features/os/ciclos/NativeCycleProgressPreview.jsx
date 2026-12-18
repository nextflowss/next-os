import { useEffect, useState } from "react";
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

export function NativeCycleProgressPreview({ empresaId, cycleId, onClose }) {
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState(false);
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
    <BaseModal open onOpenChange={(open) => { if (!open) onClose(); }}
      title="Prévia de progresso do ciclo"
      description="Somente consulta. Não altera nenhum registro, status ou custo.">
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
      <button type="button" onClick={onClose} className="mt-4 rounded-lg border border-border px-4 py-2 text-sm font-semibold">
        Fechar prévia
      </button>
    </BaseModal>
  );
}
