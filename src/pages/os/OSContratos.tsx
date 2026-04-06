import { useMemo, useState } from "react";
import { Plus, RefreshCw, Search } from "lucide-react";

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

const VIEW_OPTIONS = [
  { id: "todos", label: "Todos" },
  { id: "ativo", label: "Ativos" },
  { id: "a_vencer", label: "A vencer" },
  { id: "inadimplente", label: "Inadimplentes" },
  { id: "pausado", label: "Pausados" },
  { id: "encerrado", label: "Encerrados" },
  { id: "proposta", label: "Propostas" },
] as const;

export default function OSContratos() {
  const [selectedContrato, setSelectedContrato] = useState<Contrato | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<(typeof VIEW_OPTIONS)[number]["id"]>("todos");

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
    getFinanceiroByContratoId,
  } = useContratosPageData();

  const openCycleMutation = useOpenContractCycleMutation();

  const filteredContracts = useMemo(() => {
    return contratos.filter((contrato) => {
      const cliente = getClienteById(contrato.cliente_id);
      const produto = getProdutoById(contrato.produto_catalogo_id);
      const financeiro = getFinanceiroByContratoId(contrato.id);
      const searchValue = search.toLowerCase();

      const matchSearch =
        !search ||
        contrato.nome_contrato?.toLowerCase().includes(searchValue) ||
        contrato.codigo_contrato?.toLowerCase().includes(searchValue) ||
        cliente?.nome?.toLowerCase().includes(searchValue) ||
        produto?.nome_produto?.toLowerCase().includes(searchValue);

      let matchView = true;
      if (["ativo", "pausado", "encerrado", "proposta"].includes(view)) {
        matchView = contrato.status_contrato === view;
      }
      if (view === "a_vencer") {
        matchView = Number(financeiro?.dias_para_vencer ?? 999) >= 0 && Number(financeiro?.dias_para_vencer ?? 999) <= 7;
      }
      if (view === "inadimplente") {
        matchView = financeiro?.saude_financeira === "inadimplente" || financeiro?.status_pagamento === "atrasado";
      }

      return matchSearch && matchView;
    });
  }, [contratos, getClienteById, getFinanceiroByContratoId, getProdutoById, search, view]);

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
          <p className="text-sm text-white/40">Fluxo comercial → operacional do Next OS</p>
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

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-5">
        {[
          { label: "Contratos ativos", value: stats.ativos },
          { label: "Em proposta", value: stats.propostas },
          { label: "A vencer", value: stats.aVencer },
          { label: "Inadimplentes", value: stats.inadimplentes },
          { label: "Ticket médio", value: formatCurrencyBRL(stats.ticket) },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="mb-1 text-xs text-white/40">{card.label}</p>
            <p className="text-2xl font-black text-white">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="mb-4 flex flex-col gap-3 xl:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <input
            type="text"
            placeholder="Buscar por contrato, código, cliente ou produto..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="w-full rounded-xl border border-border bg-card py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-white/30 focus:border-next-pink/50 focus:outline-none"
          />
        </div>
        <select
          value={view}
          onChange={(event) => setView(event.target.value as (typeof VIEW_OPTIONS)[number]["id"])}
          className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-white"
        >
          {VIEW_OPTIONS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </div>

      <div className="mb-6 flex flex-wrap gap-2">
        {VIEW_OPTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setView(item.id)}
            className={`rounded-xl border px-3 py-2 text-xs font-medium transition-all ${
              view === item.id ? "border-next-pink/30 bg-next-pink/10 text-next-pink" : "border-border text-white/40 hover:text-white"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message="Não foi possível carregar os contratos." onRetry={() => void refetchAll()} />
      ) : filteredContracts.length === 0 ? (
        <EmptyBlock message="Nenhum contrato encontrado." />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px]">
              <thead>
                <tr className="border-b border-white/5">
                  {["Contrato", "Cliente", "Produto", "Status", "Valor", "Financeiro", "Ciclo atual", ""].map((header) => (
                    <th key={header} className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-white/30">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredContracts.map((contrato) => {
                  const cliente = getClienteById(contrato.cliente_id);
                  const produto = getProdutoById(contrato.produto_catalogo_id);
                  const currentCycle = getCurrentCycleByContractId(contrato.id);
                  const financeiro = getFinanceiroByContratoId(contrato.id);
                  const isOpeningCycle = openCycleMutation.isPending && openCycleMutation.variables?.contractId === contrato.id;

                  return (
                    <tr key={contrato.id} className="border-b border-white/5 transition-colors last:border-0 hover:bg-white/[0.02]">
                      <td className="px-4 py-3 align-top">
                        <p className="text-sm font-semibold text-white">{contrato.nome_contrato}</p>
                        <p className="text-xs text-white/30">{contrato.codigo_contrato || "—"}</p>
                      </td>
                      <td className="px-4 py-3 align-top text-sm text-white/60">{cliente?.nome || "Cliente não encontrado"}</td>
                      <td className="px-4 py-3 align-top text-sm text-white/40">{produto?.nome_produto || "Sem plano vinculado"}</td>
                      <td className="px-4 py-3 align-top">
                        <span className={`rounded-full border px-2 py-1 text-xs capitalize ${STATUS_CLASSES[(contrato.status_contrato ?? "proposta") as ContratoStatus] || "border-white/10 text-white/40"}`}>
                          {contrato.status_contrato ?? "proposta"}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="text-sm font-semibold text-white">{formatCurrencyBRL(contrato.valor_mensal ?? 0)}</p>
                        <p className="text-xs text-white/30">Mídia: {formatCurrencyBRL(contrato.verba_anuncio ?? 0)}</p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="text-sm text-white/60">{financeiro?.status_pagamento || "Sem registro"}</p>
                        <p className="text-xs text-white/30">
                          {financeiro?.dias_para_vencer ?? "—"} dias • {financeiro?.saude_financeira || "—"}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="text-sm text-white/60">{humanMonthRef(currentMonthRef)}</p>
                        <p className="text-xs text-white/30">{currentCycle ? currentCycle.nome_ciclo : "Ainda não aberto"}</p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button type="button" onClick={() => handleEditContract(contrato)} className="text-xs text-white/40 transition-colors hover:text-white">
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenCycle(contrato.id)}
                            disabled={isOpeningCycle || contrato.status_contrato === "encerrado"}
                            className="inline-flex items-center gap-2 rounded-xl bg-next-cyan/15 px-3 py-2 text-xs font-semibold text-next-cyan hover:bg-next-cyan/20 disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${isOpeningCycle ? "animate-spin" : ""}`} />
                            {currentCycle ? "Atualizar mês" : "Criar ciclo completo"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ContratoModal open={modalOpen} onOpenChange={handleModalChange} contrato={selectedContrato} clientes={clientes} catalogo={catalogo} />
    </div>
  );
}
