import { useState } from "react";
import { Plus, RefreshCw } from "lucide-react";

import { ErrorBlock, LoadingBlock, EmptyBlock } from "@/components/shared/PageState";
import { ContratoModal } from "@/features/os/contratos/ContratoModal";
import { useContratosPageData, useOpenContractCycleMutation } from "@/hooks/next-os/useNextOS";
import { formatCurrencyBRL, getLastDayOfMonth, humanMonthRef } from "@/lib/nextos";
import type { Contrato, ContratoStatus } from "@/types/next-os";

const STATUS_CLASSES: Record<ContratoStatus, string> = {
  ativo: "border-green-500/20 bg-green-500/10 text-green-400",
  pausado: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
  encerrado: "border-white/10 bg-white/5 text-white/30",
  proposta: "border-next-purple/20 bg-next-purple/10 text-next-purple",
};

export default function OSContratos() {
  const [selectedContrato, setSelectedContrato] = useState<Contrato | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const {
    contratos,
    clientes,
    catalogo,
    stats,
    currentMonthRef,
    isLoading,
    isFetching,
    error,
    refetchAll,
    getClienteById,
    getProdutoById,
    getCurrentCycleByContractId,
  } = useContratosPageData();

  const openCycleMutation = useOpenContractCycleMutation();

  const handleCreateContract = () => {
    setSelectedContrato(null);
    setModalOpen(true);
  };

  const handleEditContract = (contrato: Contrato) => {
    setSelectedContrato(contrato);
    setModalOpen(true);
  };

  const handleModalChange = (open: boolean) => {
    setModalOpen(open);
    if (!open) setSelectedContrato(null);
  };

  const handleOpenCycle = async (contractId: string) => {
    await openCycleMutation.mutateAsync({
      contractId,
      monthRef: currentMonthRef,
      dueDate: getLastDayOfMonth(currentMonthRef),
    });
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-white">Contratos</h1>
          <p className="text-sm text-white/40">Fluxo comercial → operacional do NEXT OS</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void refetchAll()}
            className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-white/70 transition-colors hover:text-white"
            disabled={isFetching}
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </button>

          <button
            type="button"
            onClick={handleCreateContract}
            className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90"
          >
            <Plus className="h-4 w-4" />
            Novo Contrato
          </button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: "Contratos ativos", value: stats.ativos },
          { label: "Em proposta", value: stats.propostas },
          { label: "Ticket médio", value: formatCurrencyBRL(stats.ticket) },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="mb-1 text-xs text-white/40">{card.label}</p>
            <p className="text-2xl font-black text-white">{card.value}</p>
          </div>
        ))}
      </div>

      {isLoading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message="Não foi possível carregar os contratos." onRetry={() => void refetchAll()} />
      ) : contratos.length === 0 ? (
        <EmptyBlock message="Nenhum contrato cadastrado ainda." />
      ) : (
        <div className="space-y-4">
          {contratos.map((contrato) => {
            const cliente = getClienteById(contrato.cliente_id);
            const produto = getProdutoById(contrato.produto_catalogo_id);
            const currentCycle = getCurrentCycleByContractId(contrato.id);

            const isOpeningCycle = openCycleMutation.isPending && openCycleMutation.variables?.contractId === contrato.id;

            return (
              <div key={contrato.id} className="rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-white">{contrato.nome_contrato}</h3>
                      {contrato.codigo_contrato ? <span className="text-xs text-white/30">{contrato.codigo_contrato}</span> : null}
                    </div>

                    <p className="text-sm text-white/50">{cliente?.nome || "Cliente não encontrado"}</p>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2 py-1 text-xs capitalize ${STATUS_CLASSES[(contrato.status_contrato ?? "proposta") as ContratoStatus] || "border-white/10 text-white/40"}`}>
                        {contrato.status_contrato ?? "proposta"}
                      </span>
                      <span className="text-xs text-white/30">{produto?.nome_produto || "Sem plano vinculado"}</span>
                      <span className="text-xs text-white/30">Início: {contrato.data_inicio || "—"}</span>
                      <span className="text-xs text-white/30">Fim: {contrato.data_fim || "—"}</span>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="font-semibold text-white">{formatCurrencyBRL(contrato.valor_mensal ?? 0)}</p>
                    <p className="text-xs text-white/30">Mídia: {formatCurrencyBRL(contrato.verba_anuncio ?? 0)}</p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="rounded-xl border border-border bg-secondary p-3">
                    <p className="mb-1 text-xs text-white/30">Ciclo do mês</p>
                    <p className="text-sm font-medium text-white">{humanMonthRef(currentMonthRef)}</p>
                    <p className="mt-1 text-xs text-white/40">{currentCycle ? currentCycle.nome_ciclo : "Ainda não aberto"}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-secondary p-3">
                    <p className="mb-1 text-xs text-white/30">SLA / Renovação</p>
                    <p className="text-sm font-medium text-white">{contrato.sla_aprovacao || "SLA não informado"}</p>
                    <p className="mt-1 text-xs text-white/40">Renova: {contrato.renovacao ? "sim" : "não"}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-secondary p-3">
                    <p className="mb-1 text-xs text-white/30">Pasta do cliente</p>
                    <p className="line-clamp-1 text-sm font-medium text-white">{contrato.link_pasta_cliente || "Não informada"}</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <button type="button" onClick={() => handleEditContract(contrato)} className="text-sm text-white/50 transition-colors hover:text-white">
                    Editar contrato
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleOpenCycle(contrato.id)}
                    disabled={isOpeningCycle || contrato.status_contrato === "encerrado"}
                    className="inline-flex items-center gap-2 rounded-xl bg-next-cyan/15 px-4 py-2 text-sm font-semibold text-next-cyan hover:bg-next-cyan/20 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-4 w-4 ${isOpeningCycle ? "animate-spin" : ""}`} />
                    {currentCycle ? "Atualizar fluxo do mês" : "Abrir ciclo do mês"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ContratoModal
        open={modalOpen}
        onOpenChange={handleModalChange}
        contrato={selectedContrato}
        clientes={clientes}
        catalogo={catalogo}
      />
    </div>
  );
}
