import { useEffect, useState } from "react";
import { CheckCircle2, Circle, Clock3, Loader2, Video } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { weeklyScriptsService } from "@/services/producao/weekly-scripts.service";

function dateBR(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  return m ? `${m[3]}/${m[2]}` : "Não definido";
}

export function WeeklyScriptMilestonesPanel({ cycleId, task, onSaved }) {
  const { accessProfile, isAdmin, empresaId } = useAuth();
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyIndex, setBusyIndex] = useState(0);
  const [error, setError] = useState("");
  const owners = [...new Set([
    task?.responsavel_id, ...(Array.isArray(task?.responsaveis_ids) ? task.responsaveis_ids : []),
  ].filter(Boolean))];
  const canRelease = isAdmin || owners.includes(accessProfile?.id) || owners.includes(accessProfile?.user_id);

  useEffect(() => {
    let active = true;
    setPlan(null);
    setLoading(true);
    setError("");
    weeklyScriptsService.list(cycleId).then((value) => {
      if (active) setPlan(value);
    }).catch((reason) => {
      if (active) setError(reason?.message || "Não foi possível consultar os roteiros do ciclo.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [cycleId, empresaId]);

  const perform = async (item, operation) => {
    if (!canRelease || busyIndex) return;
    const answer = operation === "release"
      ? window.confirm(item.released
        ? `Verificar e registrar o aviso pendente de ${item.title} sem duplicar liberações?`
        : `Liberar ${item.title} para o videomaker agendar a gravação? Essa ação notificará o responsável.`)
      : window.confirm(`Confirma que o roteiro do ${item.title} já foi criado, mesmo fora do Next OS?`);
    if (!answer) return;
    setBusyIndex(item.index);
    try {
      const updated = operation === "release"
        ? await weeklyScriptsService.release(cycleId, item.index)
        : await weeklyScriptsService.confirmGenerated(cycleId, item.index);
      setPlan(operation === "release" && updated.notificationQueued === false
        ? { ...updated, items: (updated.items || []).map((row) =>
            row.index === item.index ? { ...row, handoffEventPending: true } : row) }
        : updated);
      if (operation === "release") {
        if (updated.notificationQueued) toast.success(`${item.title}: aviso ao videomaker registrado para o próximo horário comercial.`);
        else toast.warning(`${item.title} liberado, mas o registro da notificação falhou. Use "Repetir aviso".`);
      } else {
        toast.success(`${item.title} marcado como gerado. A liberação para gravação continua pendente.`);
      }
      onSaved?.();
    } catch (reason) {
      toast.error(reason?.message || "Não foi possível atualizar o roteiro.");
    } finally { setBusyIndex(0); }
  };

  return (
    <section className="space-y-3 rounded-2xl border border-next-cyan/20 bg-next-cyan/5 p-4">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold text-foreground"><Video className="h-4 w-4" /> Roteiros por vídeo</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Briefing e pautas: até 3 dias úteis. Cada semana: 2 dias úteis para o roteiro.
          Roteiros adiantados continuam disponíveis; somente os liberados contam como prontos para gravação.
        </p>
      </div>
      {loading && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando prazos individuais...</p>}
      {error && <p role="alert" className="text-sm text-amber-400">{error}</p>}
      {plan && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card p-3">
            <div>
              <p className="text-xs text-muted-foreground">Roteiros liberados para gravação</p>
              <p className="text-xl font-black text-foreground">{plan.releasedCount}/{plan.total}</p>
            </div>
            <div className="text-right text-xs text-muted-foreground">
              <p>{plan.generatedCount} gerado(s)</p>
              <p>{plan.pendingCount} pendente(s) de geração ou aprovação</p>
              <p>Briefing/pautas: {dateBR(plan.briefingDue)}</p>
            </div>
          </div>
          {!plan.total && <p className="text-sm text-muted-foreground">O produto do ciclo ainda não define vídeos para roteirizar.</p>}
          {plan.items?.map((item) => (
            <div key={item.index} className="rounded-xl border border-border bg-card p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  {item.released
                    ? <CheckCircle2 className="h-4 w-4 text-green-400" />
                    : <Circle className="h-4 w-4 text-muted-foreground" />}
                  <div>
                    <p className="text-sm font-semibold text-foreground">{item.title} · Semana {item.week}</p>
                    <p className="flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="h-3 w-3" /> Prazo do roteiro: {dateBR(item.due)}</p>
                    <p className="text-xs text-muted-foreground">Gravação até {dateBR(item.recordingDue)} · Edição até {dateBR(item.editingDue)}</p>
                    {item.needsReplan && !item.released && (
                      <p className="mt-1 text-xs font-semibold text-amber-400">
                        Atenção: o prazo do roteiro ultrapassa a gravação prevista. Reagende a captação antes de cobrar atraso do videomaker.
                      </p>
                    )}
                  </div>
                </div>
                <span className="text-xs font-semibold text-foreground">
                  {item.released ? "Liberado" : item.generated ? "Criado · aguardando aprovação/liberação" : "A criar"}
                </span>
              </div>
              {item.link && (
                <a href={item.link} target="_blank" rel="noreferrer" className="mt-2 inline-block break-all text-xs text-next-cyan underline">
                  Ver roteiro existente
                </a>
              )}
              {canRelease && item.released && item.handoffEventPending && (
                <button type="button" disabled={!!busyIndex} onClick={() => void perform(item, "release")}
                  className="mt-3 rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-400 disabled:opacity-50">
                  {busyIndex === item.index ? "Verificando..." : "Repetir aviso ao videomaker"}
                </button>
              )}
              {canRelease && !item.released && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {!item.generated && (
                    <button type="button" onClick={() => void perform(item, "confirm_generated")} disabled={!!busyIndex}
                      className="rounded-lg border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground disabled:opacity-50">
                      {busyIndex === item.index ? "Salvando..." : "Confirmar roteiro feito fora do sistema"}
                    </button>
                  )}
                  {item.generated && (
                    <button type="button" onClick={() => void perform(item, "release")} disabled={!!busyIndex}
                      className="rounded-lg bg-next-pink px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                      {busyIndex === item.index ? "Liberando..." : "Liberar este roteiro para gravação"}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          <p className="text-[11px] leading-5 text-muted-foreground">
            A liberação manual confirma somente o vídeo selecionado. Não exige PDF no Drive.
            O videomaker recebe a orientação para entrar em contato com o cliente e agendar a gravação.
          </p>
        </>
      )}
    </section>
  );
}
