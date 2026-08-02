import { useState } from "react";
import { CheckCircle, ExternalLink, Loader2, X } from "lucide-react";
import { useEnsureDriveStructureMutation, useOpenContractCycleMutation } from "@/hooks/next-os/useNextOS";
import { getCurrentMonthRef, getLastDayOfMonth, humanMonthRef } from "@/lib/nextos";
import { CycleResponsibilityFields, hasRequiredGeneratedTaskAssignments } from "@/components/os/CycleResponsibilityFields";

export function GerarCicloDialog({ contrato, cliente, produto, cicloExistente, onClose }) {
  const [monthRef, setMonthRef] = useState(getCurrentMonthRef());
  const [dueDate, setDueDate] = useState(getLastDayOfMonth(getCurrentMonthRef()));
  const [resultado, setResultado] = useState(null);
  const [responsavelId, setResponsavelId] = useState(cicloExistente?.responsavel_id || "");
  const [taskAssignments, setTaskAssignments] = useState({});

  const openCycleMutation = useOpenContractCycleMutation();
  const ensureDriveStructure = useEnsureDriveStructureMutation();

  const handleMonthChange = (value) => {
    setMonthRef(value);
    setDueDate(getLastDayOfMonth(value) || dueDate);
  };

  const handleGerar = async () => {
    const result = await openCycleMutation.mutateAsync({
      contractId: contrato.id,
      monthRef,
      dueDate,
      overwriteTasks: false,
      responsavelId,
      taskAssignments,
    });
    setResultado(result);
  };
  const handleRetryDrive = async () => {
    if (!resultado?.cycle?.id) return;
    const driveResult = await ensureDriveStructure.mutateAsync({
      clienteId: resultado.cycle.cliente_id,
      cicloId: resultado.cycle.id,
      mesReferencia: resultado.cycle.mes_referencia,
    });
    setResultado((current) => ({
      ...current,
      driveWarning: null,
      driveResult,
      cycle: { ...current.cycle, ...(driveResult?.ciclo || {}) },
    }));
  };

  const jaExisteCicloParaMes = cicloExistente?.mes_referencia === monthRef;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 text-foreground"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-black">Gerar ciclo mensal</h2>
          <button onClick={onClose} className="text-foreground/40 hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        {resultado ? (
          /* ── Estado de sucesso ─────────────────────────────────── */
          <div className="space-y-4 text-center">
            <CheckCircle className="mx-auto h-12 w-12 text-green-400" />
            <p className="text-base font-semibold text-foreground">
              Ciclo {resultado.existed ? "atualizado" : "criado"} com sucesso!
            </p>
            <div className="rounded-xl border border-border bg-secondary p-4 text-left text-sm text-muted-foreground space-y-1">
              <p><span className="font-medium text-foreground">Ciclo:</span> {resultado.cycle?.nome_ciclo}</p>
              <p><span className="font-medium text-foreground">Mês:</span> {humanMonthRef(resultado.cycle?.mes_referencia)}</p>
              <p><span className="font-medium text-foreground">Prazo:</span> {resultado.cycle?.prazo_do_mes || "—"}</p>
            </div>
            {resultado.driveWarning ? (
              <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-4 text-left text-sm text-yellow-300">
                <p>{resultado.driveWarning.message}</p>
                <button
                  type="button"
                  onClick={() => void handleRetryDrive()}
                  disabled={ensureDriveStructure.isPending}
                  className="mt-3 rounded-lg border border-yellow-500/30 px-3 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {ensureDriveStructure.isPending ? "Tentando novamente..." : "Tentar criar estrutura novamente"}
                </button>
              </div>
            ) : null}
            <a
              href="/os/ciclos"
              className="inline-flex items-center gap-2 rounded-xl bg-next-cyan/15 px-4 py-2.5 text-sm font-semibold text-next-cyan hover:bg-next-cyan/20"
            >
              <ExternalLink className="h-4 w-4" /> Ver ciclos mensais
            </a>
            <div>
              <button onClick={onClose} className="mt-1 text-sm text-muted-foreground hover:text-foreground">
                Fechar
              </button>
            </div>
          </div>
        ) : (
          /* ── Formulário de confirmação ────────────────────────── */
          <div className="space-y-4">
            {/* Resumo do contrato */}
            <div className="rounded-xl border border-border bg-secondary p-4 text-sm space-y-1">
              <p><span className="text-muted-foreground">Contrato:</span> <span className="font-semibold">{contrato.nome_contrato}</span></p>
              <p><span className="text-muted-foreground">Cliente:</span> {cliente?.nome || "—"}</p>
              <p><span className="text-muted-foreground">Plano:</span> {produto?.nome_produto || "Sem plano vinculado"}</p>
              {produto && (
                <p>
                  <span className="text-muted-foreground">Entregas:</span>{" "}
                  {[
                    produto.qtd_videos ? `${produto.qtd_videos} vídeos` : null,
                    produto.qtd_stories ? `${produto.qtd_stories} stories` : null,
                    produto.inclui_consultoria ? "consultoria" : null,
                  ].filter(Boolean).join(" • ") || "Conforme contrato"}
                </p>
              )}
            </div>

            {/* Seleção de mês */}
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Mês de referência *</span>
              <input
                type="month"
                value={monthRef}
                onChange={(e) => handleMonthChange(e.target.value)}
                className="w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none"
              />
            </label>

            <CycleResponsibilityFields
              responsibleId={responsavelId}
              onResponsibleChange={setResponsavelId}
              taskAssignments={taskAssignments}
              onTaskAssignmentChange={(type, responsibleId) => setTaskAssignments((current) => ({ ...current, [type]: responsibleId }))}
              includeTaskAssignments
              disabled={openCycleMutation.isPending}
            />

            {/* Prazo do mês */}
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Prazo do mês</span>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none"
              />
            </label>

            {/* Aviso de ciclo já existente */}
            {jaExisteCicloParaMes && (
              <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-400">
                ⚠️ Já existe um ciclo para <strong>{humanMonthRef(monthRef)}</strong>. Ao confirmar, o ciclo será atualizado (tarefas e peças existentes serão preservadas).
              </div>
            )}

            {/* Aviso de contrato sem plano */}
            {!contrato.produto_catalogo_id && (
              <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                ⚠️ Este contrato não possui um plano do Catálogo vinculado. As tarefas e peças padrão não serão geradas automaticamente.
              </div>
            )}

            {/* Prévia do que será gerado */}
            <div className="rounded-xl border border-border bg-secondary/50 p-4 text-xs text-muted-foreground space-y-1">
              <p className="font-semibold text-foreground text-sm mb-2">O sistema irá gerar:</p>
              <p>✦ CicloMensal para <strong>{humanMonthRef(monthRef)}</strong></p>
              <p>✦ {produto?.qtd_videos || 0} peça(s) de conteúdo padrão</p>
              <p>✦ 8 tarefas operacionais padrão</p>
              <p>✦ Registro(s) financeiro(s) vinculado(s)</p>
            </div>

            {/* Ações */}
            <div className="flex justify-end gap-3 pt-1">
              <button
                onClick={onClose}
                className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60"
              >
                Cancelar
              </button>
              <button
                onClick={() => void handleGerar()}
                disabled={openCycleMutation.isPending || contrato.status_contrato === "encerrado" || !responsavelId || !hasRequiredGeneratedTaskAssignments(taskAssignments)}
                className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {openCycleMutation.isPending ? (
                  <><Loader2 className="h-4 w-4 animate-spin" /> Gerando...</>
                ) : (
                  "Confirmar e gerar ciclo"
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
