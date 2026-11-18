import { useState } from "react";
import { CheckCircle, ExternalLink, Loader2, X } from "lucide-react";
import { useEnsureDriveStructureMutation, useOpenContractCycleMutation } from "@/hooks/next-os/useNextOS";
import { getCurrentMonthRef, getLastDayOfMonth } from "@/lib/nextos";
import { contractCyclePeriodForDate, cyclePeriodDisplay, validateOperationalCycleDates } from "@/services/contratos/contract-cycle-period";
import { CycleResponsibilityFields } from "@/components/os/CycleResponsibilityFields";
import { formatDeliverablesSummary } from "@/features/os/catalogo/catalogo.options";
import { formatDateBR } from "@/lib/date-format";

export function GerarCicloDialog({ contrato, cliente, produto, cicloExistente, onClose }) {
  const initialPeriod = contractCyclePeriodForDate(contrato);
  const [startDate, setStartDate] = useState(cicloExistente?.periodo_inicio || initialPeriod?.startDate || `${getCurrentMonthRef()}-01`);
  const [endDate, setEndDate] = useState(cicloExistente?.periodo_fim || initialPeriod?.endDate || getLastDayOfMonth());
  const [dueDate, setDueDate] = useState(cicloExistente?.prazo_do_mes || initialPeriod?.endDate || getLastDayOfMonth());
  const [formError, setFormError] = useState("");
  const [resultado, setResultado] = useState(null);
  const [responsaveisIds, setResponsaveisIds] = useState(() => {
    if (Array.isArray(cicloExistente?.responsaveis_ids) && cicloExistente.responsaveis_ids.length) return cicloExistente.responsaveis_ids.filter(Boolean);
    return cicloExistente?.responsavel_id ? [cicloExistente.responsavel_id] : [];
  });
  const responsavelId = responsaveisIds[0] || "";

  const openCycleMutation = useOpenContractCycleMutation();
  const ensureDriveStructure = useEnsureDriveStructureMutation();

  const handleGerar = async () => {
    if (openCycleMutation.isPending) return;
    setFormError("");
    try {
      validateOperationalCycleDates(startDate, endDate, dueDate);
      const result = await openCycleMutation.mutateAsync({
      contractId: contrato.id,
      monthRef: startDate.slice(0, 7), // identificador interno para Drive/contratos
      startDate,
      endDate,
      dueDate,
      allowPeriodOverwrite: jaExisteCicloParaMes,
      responsavelId,
      responsaveisIds,
      prepareDrive: false,
    });
    setResultado({ ...result, drivePreparing: true });
    if (!result?.cycle?.id || !result?.cycle?.cliente_id) {
      setResultado(result);
      return;
    }
    void ensureDriveStructure.mutateAsync({
      clienteId: result.cycle.cliente_id,
      cicloId: result.cycle.id,
      mesReferencia: result.cycle.mes_referencia,
    }).then((driveResult) => {
      setResultado((current) => current ? ({
        ...current,
        drivePreparing: false,
        driveWarning: null,
        driveResult,
        cycle: { ...current.cycle, ...(driveResult?.ciclo || {}) },
      }) : current);
    }).catch((error) => {
      setResultado((current) => current ? ({
        ...current,
        drivePreparing: false,
        driveWarning: {
          code: error?.code || "DRIVE_STRUCTURE_FAILED",
          message: error?.message || "O ciclo foi criado, mas a estrutura do Drive ainda não ficou pronta.",
        },
      }) : current);
    });
    } catch (error) {
      setFormError(error?.message || "Não foi possível criar o ciclo.");
    }
  };
  const handleRetryDrive = async () => {
    if (!resultado?.cycle?.id) return;
    setResultado((current) => current ? ({ ...current, drivePreparing: true, driveWarning: null }) : current);
    try {
      const driveResult = await ensureDriveStructure.mutateAsync({
        clienteId: resultado.cycle.cliente_id,
        cicloId: resultado.cycle.id,
        mesReferencia: resultado.cycle.mes_referencia,
      });
      setResultado((current) => current ? ({
        ...current,
        drivePreparing: false,
        driveWarning: null,
        driveResult,
        cycle: { ...current.cycle, ...(driveResult?.ciclo || {}) },
      }) : current);
    } catch (error) {
      setResultado((current) => current ? ({
        ...current,
        drivePreparing: false,
        driveWarning: {
          code: error?.code || "DRIVE_STRUCTURE_FAILED",
          message: error?.message || "A estrutura do Drive ainda não ficou pronta.",
        },
      }) : current);
    }
  };

  const jaExisteCicloParaMes = cicloExistente?.mes_referencia === startDate.slice(0, 7);
  const validDates = Boolean(startDate && endDate && dueDate && startDate <= endDate && dueDate >= startDate);
  const precisaReconectarGoogle = resultado?.driveWarning?.code === "GOOGLE_NOT_CONNECTED";

  return (
    <div
      className="os-modal-overlay fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 p-3 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="my-2 max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-5 text-foreground sm:my-0 sm:max-h-[calc(100dvh-2rem)] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-black">Gerar ciclo</h2>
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
              <p><span className="font-medium text-foreground">Período:</span> {cyclePeriodDisplay(resultado.cycle, contrato, "numeric") || `${formatDateBR(resultado.cycle?.periodo_inicio)} a ${formatDateBR(resultado.cycle?.periodo_fim)}`}</p>
              <p><span className="font-medium text-foreground">Data limite do ciclo:</span> {formatDateBR(resultado.cycle?.prazo_do_mes)}</p>
            </div>
            {resultado.drivePreparing ? (
              <div className="flex items-center gap-3 rounded-xl border border-next-cyan/20 bg-next-cyan/10 p-4 text-left text-sm text-next-cyan">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <div>
                  <p className="font-semibold">Preparando Google Drive...</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">O ciclo já está criado. Esta etapa continua em segundo plano.</p>
                </div>
              </div>
            ) : resultado.driveResult ? (
              <div className="rounded-xl border border-green-500/20 bg-green-500/10 p-4 text-left text-sm text-green-300">
                {resultado.driveResult.message || (resultado.driveResult.alreadyExisted
                  ? "A estrutura do Drive já estava criada."
                  : "Google Drive pronto para este ciclo.")}
              </div>
            ) : null}
            {resultado.driveWarning ? (
              <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/10 p-4 text-left text-sm text-yellow-300">
                <p>{resultado.driveWarning.message}</p>
                {precisaReconectarGoogle ? (
                  <a
                    href="/os/config"
                    className="mt-3 inline-flex rounded-lg border border-yellow-500/30 px-3 py-2 text-xs font-semibold"
                  >
                    Conectar Google Workspace
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleRetryDrive()}
                    disabled={ensureDriveStructure.isPending}
                    className="mt-3 rounded-lg border border-yellow-500/30 px-3 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    {ensureDriveStructure.isPending ? "Tentando novamente..." : "Tentar criar estrutura novamente"}
                  </button>
                )}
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
                <p><span className="text-muted-foreground">Entregáveis:</span>{" "}{formatDeliverablesSummary(produto)}</p>
              )}
            </div>

            {/* Datas reais do periodo operacional: nao confundir com competencia interna. */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Início do ciclo *</span>
                <input aria-label="Início do ciclo" type="date" required value={startDate}
                  onChange={(e) => { setStartDate(e.target.value); setFormError(""); }}
                  className="w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Fim do período *</span>
                <input aria-label="Fim do período" type="date" required min={startDate} value={endDate}
                  onChange={(e) => { setEndDate(e.target.value); setFormError(""); }}
                  className="w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none" />
              </label>
            </div>

            <CycleResponsibilityFields
              responsibleId={responsavelId}
              onResponsibleChange={() => {}}
              responsibleIds={responsaveisIds}
              onResponsibleIdsChange={setResponsaveisIds}
              disabled={openCycleMutation.isPending}
            />

            {/* Data limite operacional do ciclo */}
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Data limite do ciclo</span>
              <input
                type="date"
                aria-label="Data limite do ciclo"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none"
              />
              <span className="mt-1 block text-xs text-muted-foreground">Prazo operacional independente do fim do período. Não altera o vencimento financeiro do contrato.</span>
            </label>

            {/* Aviso de ciclo já existente */}
            {jaExisteCicloParaMes && (
              <div className="rounded-xl border border-yellow-500/20 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-400">
                ⚠️ Já existe um ciclo iniciado neste mês. Ao confirmar, as datas e os responsáveis do ciclo serão atualizados; tarefas e entregáveis já gerados serão preservados.
              </div>
            )}

            {/* Aviso de contrato sem plano */}
            {!contrato.produto_catalogo_id && (
              <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                ⚠️ Este contrato não possui um plano do Catálogo vinculado. O ciclo pode ser criado, mas a geração posterior de tarefas e entregáveis ficará sem um modelo de entregáveis.
              </div>
            )}

            {/* Prévia do que será gerado */}
            <div className="rounded-xl border border-border bg-secondary/50 p-4 text-xs text-muted-foreground space-y-1">
              <p className="font-semibold text-foreground text-sm mb-2">Nesta etapa o sistema irá:</p>
              <p>✦ Criar ou atualizar o período <strong>{formatDateBR(startDate)} a {formatDateBR(endDate)}</strong></p>
              <p>✦ Definir os responsáveis operacionais do ciclo</p>
              <p>✦ Preparar/sincronizar a estrutura do período no Drive</p>
              <p className="pt-2">Tarefas são geradas manualmente no ciclo. Entregáveis nascem quando a tarefa de edição começa. Cobranças são geradas separadamente no contrato.</p>
            </div>

            {!validDates ? <p className="text-xs text-amber-300">Confira as datas: fim e data limite devem ser iguais ou posteriores ao início.</p> : null}
            {formError ? <p role="alert" className="text-xs text-red-400">{formError}</p> : null}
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
                disabled={openCycleMutation.isPending || !validDates || contrato.status_contrato === "encerrado" || responsaveisIds.length === 0}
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
