import { ListToolbar, CompactFilterSelect } from "@/components/os/ListToolbar";
import { ContractLegalNotice } from "@/features/os/contratos/ContractLegalNotice";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, DollarSign, ExternalLink, FileStack, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorBlock, LoadingBlock, EmptyBlock } from "@/components/shared/PageState";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ContratoModal } from "@/features/os/contratos/ContratoModal";
import { GerarCicloDialog } from "@/features/os/contratos/GerarCicloDialog";
import { GerarCobrancasDialog } from "@/features/os/contratos/GerarCobrancasDialog";
import { ConsolidarContratosDialog } from "@/features/os/contratos/ConsolidarContratosDialog";
import { ContractTerminationDialog } from "@/features/os/contratos/ContractTerminationDialog";
import { AtivarContratoDialog } from "@/features/os/contratos/AtivarContratoDialog";
import { useContratosPageData, useDeleteContratoMutation } from "@/hooks/next-os/useNextOS";
import { formatCurrencyBRL, humanMonthRef } from "@/lib/nextos";
import { MetricGrid } from "@/components/os/MetricGrid";
import { useAuth } from "@/lib/AuthContext";
import { authorizedDataService } from "@/services/access/access.service";
import { undoContractTermination } from "@/services/contratos/undo-contract-termination";
import { buildContractFinancialSchedule, isSameContractScheduleInstallment } from "@/services/contratos/contract-financial-schedule";

const STATUS_CLASSES = {
  ativo: "border-green-500/20 bg-green-500/10 text-green-400",
  pausado: "border-yellow-500/20 bg-yellow-500/10 text-yellow-400",
  encerrado: "border-border bg-secondary text-muted-foreground",
  proposta: "border-next-purple/20 bg-next-purple/10 text-next-purple",
};

function isContractTermEnded(contrato) {
  if (!contrato?.data_fim) return false;
  return String(contrato.data_fim) < new Date().toISOString().slice(0, 10);
}

function isRecurringOperation(produto, contrato) {
  if (produto) {
    return produto.categoria_produto === "recorrente"
      || ["recorrencia", "assinatura"].includes(String(produto.tipo_contrato || ""));
  }
  return String(contrato?.tipo_valor || "") === "mensal";
}

function hasCompleteGeneratedSchedule(contrato, cliente, financeiro = []) {
  if (!contrato?.id) return false;
  const schedule = buildContractFinancialSchedule({ contract: contrato, client: cliente });
  if (!schedule.automatic || !schedule.installments?.length) return false;
  const related = financeiro.filter((item) => (
    item.contrato_id === contrato.id
    && item.arquivado !== true
    && (!item.natureza || item.natureza === "conta_receber")
    && (!item.origem_lancamento || item.origem_lancamento === "contrato")
  ));
  return schedule.installments.every((installment) => related.some((item) => isSameContractScheduleInstallment(item, installment)));
}

const VIEW_OPTIONS = [
  { id: "todos", label: "Todos" },
  { id: "ativo", label: "Ativos" },
  { id: "a_vencer", label: "A vencer" },
  { id: "inadimplente", label: "Inadimplentes" },
  { id: "pausado", label: "Pausados" },
  { id: "encerrado", label: "Encerrados" },
  { id: "arquivado", label: "Arquivados" },
  { id: "proposta", label: "Propostas" },
];

export default function OSContratos() {
  const { canPerform } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const contractDeepLink = searchParams.get("contrato") || "";
  const draftRequested = searchParams.get("novo") === "1" && !contractDeepLink;
  const draftClientId = draftRequested ? searchParams.get("cliente") || "" : "";
  const draftProposalId = draftRequested ? searchParams.get("proposta") || "" : "";
  const [draftContext, setDraftContext] = useState(null);
  const [draftError, setDraftError] = useState("");
  const canCreateContract = canPerform("create", "Contrato");
  const canUpdateContract = canPerform("update", "Contrato");
  const canDeleteContract = canPerform("delete", "Contrato");
  const canReadDocuments = canPerform("read", "ContratoDocumento");
  const canCreateFinance = canPerform("create", "Financeiro");
  const canCreateCycle = canPerform("create", "CicloMensal");
  const [selectedContrato, setSelectedContrato] = useState(null);
  const [cicloDialog, setCicloDialog] = useState(null);
  const [cobrancasDialog, setCobrancasDialog] = useState(null);
  const [activationDialog, setActivationDialog] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedContractIds, setSelectedContractIds] = useState([]);
  const [consolidateOpen, setConsolidateOpen] = useState(false);
  const [terminationDialog, setTerminationDialog] = useState(null);
  const [undoingContractId, setUndoingContractId] = useState("");
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const deleteContrato = useDeleteContratoMutation();
  const [search, setSearch] = useState("");
  const [view, setView] = useState("ativo");

  const {
    contratos, clientes, catalogo, financeiro, stats, currentMonthRef,
    isLoading, isFetching, error, refetchAll, hasConfirmedContracts,
    financialSummaryAvailable, auxiliaryReadFailures, cycleDataAvailable,
    projectDataAvailable, clientDataAvailable, catalogDataAvailable,
    getClienteById, getProdutoById, getCurrentCycleByContractId, getProjectByContractId, getFinanceiroByContratoId,
  } = useContratosPageData();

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
      if (["ativo", "pausado", "encerrado", "proposta"].includes(view)) matchView = contrato.status_contrato === view && contrato.arquivado !== true;
      if (view === "arquivado") matchView = contrato.arquivado === true;
      if (view === "a_vencer") matchView = contrato.arquivado !== true && Boolean(financeiro) && Number(financeiro?.dias_para_vencer ?? 999) >= 0 && Number(financeiro?.dias_para_vencer ?? 999) <= 7;
      if (view === "inadimplente") matchView = contrato.arquivado !== true && Boolean(financeiro) && (["atrasado", "inadimplente"].includes(financeiro?.saude_financeira) || financeiro?.status_pagamento === "atrasado");
      return matchSearch && matchView;
    });
  }, [contratos, getClienteById, getFinanceiroByContratoId, getProdutoById, search, view]);

  useEffect(() => {
    if (!contractDeepLink || !contratos.length) return;
    const contract = contratos.find((item) => String(item.id) === String(contractDeepLink));
    if (!contract) return;
    setSelectedContrato(contract);
    setModalOpen(true);
  }, [contractDeepLink, contratos]);

  const draftClientAvailable = Boolean(draftClientId && clientes.some(client => String(client.id) === draftClientId && client.arquivado !== true));
  useEffect(() => {
    let live = true;
    setDraftContext(null);
    setDraftError("");
    if (!draftRequested) return;
    if (!canCreateContract) { setDraftError("Seu perfil não permite criar contratos."); return; }
    if (!clientDataAvailable) return;
    if (!draftClientAvailable) { setDraftError("O cliente solicitado não está disponível. Volte ao CRM."); return; }
    const prepare = async () => {
      try {
        let proposalCode = "";
        if (draftProposalId) {
          const source = await authorizedDataService.getRecord("ConversaIA", draftProposalId);
          if (source.id !== draftProposalId || source.tipo !== "proposta" || source.cliente_id !== draftClientId || source.possui_relatorio !== true || !source.codigo_proposta || source.arquivado === true || !["ativa", "finalizada"].includes(source.status)) throw new Error("A proposta não possui vínculo confirmado com este cliente.");
          proposalCode = source.codigo_proposta;
        }
        if (!live) return;
        setDraftContext({ clientId: draftClientId, proposalId: draftProposalId, proposalCode });
        setSelectedContrato(null); setView("proposta"); setModalOpen(true);
      } catch (error) { if (live) setDraftError(error?.message || "Não foi possível confirmar a proposta."); }
    };
    void prepare();
    return () => { live = false; };
  }, [draftRequested, draftClientId, draftProposalId, canCreateContract, clientDataAvailable, draftClientAvailable]);

  const clearDraftParams = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("contrato"); next.delete("novo"); next.delete("cliente"); next.delete("proposta");
    setSearchParams(next, {replace:true});
  };

  const selectedContracts = useMemo(() => contratos.filter((contrato) => selectedContractIds.includes(contrato.id)), [contratos, selectedContractIds]);
  const selectedClientId = selectedContracts[0]?.cliente_id || "";
  const toggleContractSelection = (contrato) => {
    setSelectedContractIds((current) => {
      if (current.includes(contrato.id)) return current.filter((id) => id !== contrato.id);
      const first = contratos.find((item) => item.id === current[0]);
      if (first && first.cliente_id !== contrato.cliente_id) return current;
      return [...current, contrato.id];
    });
  };

  const handleCreateContract = () => { if (draftRequested || contractDeepLink) clearDraftParams(); setDraftContext(null); setSelectedContrato(null); setModalOpen(true); };
  const handleEditContract = (c) => { setSelectedContrato(c); setModalOpen(true); };
  const handleModalChange = (open) => {
    setModalOpen(open);
    if (!open) {
      setSelectedContrato(null);
      if (contractDeepLink || draftRequested) clearDraftParams();
      setDraftContext(null);
    }
  };
  const handleAbrirAtivacao = (e, contrato) => {
    e.stopPropagation();
    setActivationDialog({
      contrato,
      cliente: getClienteById(contrato.cliente_id),
      produto: getProdutoById(contrato.produto_catalogo_id),
    });
  };
  const handleAbrirCicloDialog = (e, contrato) => {
    e.stopPropagation();
    const cliente = getClienteById(contrato.cliente_id);
    const produto = getProdutoById(contrato.produto_catalogo_id);
    const cicloExistente = getCurrentCycleByContractId(contrato.id);
    setCicloDialog({ contrato, cliente, produto, cicloExistente });
  };
  const handleAbrirCobrancasDialog = (e, contrato) => {
    e.stopPropagation();
    const cliente = getClienteById(contrato.cliente_id);
    const produto = getProdutoById(contrato.produto_catalogo_id);
    setCobrancasDialog({ contrato, cliente, produto });
  };
  const handleUndoTermination = async (event, contrato) => {
    event.stopPropagation();
    if (!window.confirm("Desfazer o encerramento deste contrato? O contrato, ciclos/projetos e cobranças canceladas pela mesma rescisão serão restaurados nos próprios registros.")) return;
    setUndoingContractId(contrato.id);
    try {
      const result = await undoContractTermination(contrato);
      toast.success(`Encerramento desfeito. ${result.cyclesRestored} ciclo(s) e ${result.accountsReopened} cobrança(s) restaurados.`);
      void refetchAll();
    } catch (error) {
      toast.error(error?.message || "Não foi possível desfazer o encerramento.");
    } finally {
      setUndoingContractId("");
    }
  };

  const handleRequestPermanentDelete = (event, contrato) => {
    event.stopPropagation();
    if (!canDeleteContract || contrato?.status_contrato !== "encerrado") return;

    // A validação definitiva já acontece no backend no mesmo comando de exclusão.
    // Abrimos a confirmação imediatamente para evitar uma segunda rodada de consultas.
    setDeleteCandidate({ contrato });
  };

  const handleConfirmPermanentDelete = async () => {
    const contrato = deleteCandidate?.contrato;
    if (!contrato?.id) return;
    try {
      await deleteContrato.mutateAsync({ id: contrato.id, clientId: contrato.cliente_id });
      setSelectedContractIds((current) => current.filter((id) => id !== contrato.id));
      setDeleteCandidate(null);
    } catch {
      // O hook já exibe a mensagem segura retornada pelo servidor.
    }
  };

  return (
    <div className="os-page">
      <ListToolbar title="Contratos" search={search} onSearchChange={setSearch} searchLabel="Buscar contratos, clientes ou produtos"
        actions={<>
          <button type="button" aria-label="Atualizar contratos" title="Atualizar" onClick={() => void refetchAll()} disabled={isFetching} className="os-toolbar-icon"><RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /></button>
          {canCreateContract && selectedContracts.length >= 2 ? <button type="button" aria-label="Consolidar contratos" onClick={() => setConsolidateOpen(true)} className="os-toolbar-icon"><FileStack className="h-4 w-4" /></button> : null}
          {canCreateContract ? <button type="button" aria-label="Novo Contrato" onClick={handleCreateContract} className="os-toolbar-primary"><Plus className="h-4 w-4" /> Novo</button> : null}
        </>}
        controls={<CompactFilterSelect label="Filtrar contratos por status" value={view} onChange={setView} options={VIEW_OPTIONS} />}
      />
      <ContractLegalNotice />
      {draftError ? <div role="alert" className="mb-3 rounded-xl border border-border bg-card p-3 text-sm">{draftError} <button type="button" onClick={clearDraftParams} className="font-semibold text-next-pink">Voltar aos contratos</button></div> : draftRequested && !draftContext ? <p role="status" className="mb-3 text-xs text-muted-foreground">Confirmando o cliente e a origem comercial...</p> : null}

      <MetricGrid className="sm:grid-cols-3" items={[
          { label: "Contratos ativos", value: hasConfirmedContracts ? stats.ativos : "—" },
          { label: "Em proposta", value: hasConfirmedContracts ? stats.propostas : "—" },
          { label: "A vencer", value: financialSummaryAvailable ? stats.aVencer : "—" },
          { label: "Inadimplentes", value: financialSummaryAvailable ? stats.inadimplentes : "—" },
          { label: "Ticket médio", value: hasConfirmedContracts ? formatCurrencyBRL(stats.ticket) : "—" },
          { label: "Encerrados", value: hasConfirmedContracts ? contratos.filter((item) => item.status_contrato === "encerrado").length : "—" },
        ]} />

      {auxiliaryReadFailures?.length > 0 ? (
        <p role="status" className="mb-3 rounded-xl border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
          Contratos preservados. Dados complementares indisponíveis: {auxiliaryReadFailures.join(", ")}. Use Atualizar para consultar novamente.
        </p>
      ) : null}

      {isLoading ? <LoadingBlock /> : error ? (
        <ErrorBlock message="Não foi possível carregar os contratos." onRetry={() => void refetchAll()} />
      ) : filteredContracts.length === 0 ? <EmptyBlock message="Nenhum contrato encontrado." /> : (
        <>
          <div className="space-y-3 md:hidden">
            {filteredContracts.map((contrato) => {
              const cliente = getClienteById(contrato.cliente_id);
              const produto = getProdutoById(contrato.produto_catalogo_id);
              const currentCycle = getCurrentCycleByContractId(contrato.id);
              const currentProject = getProjectByContractId(contrato.id);
              const recorrente = isRecurringOperation(produto, contrato);
              const operacao = recorrente ? currentCycle : currentProject;
              const financeiroResumo = getFinanceiroByContratoId(contrato.id);
              const cobrancasGeradas = hasCompleteGeneratedSchedule(contrato, cliente, financeiro);
              const vigenciaEncerrada = isContractTermEnded(contrato);
              return (
                <article
                  key={contrato.id}
                  className="rounded-2xl border border-border bg-card p-4"
                  onClick={() => { if (canUpdateContract || canReadDocuments) handleEditContract(contrato); }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-base font-black leading-tight text-foreground">{contrato.nome_contrato}</p>
                      <p className="mt-1 break-all text-xs text-muted-foreground">{contrato.codigo_contrato || "—"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className={`rounded-full border px-2 py-1 text-[11px] capitalize ${contrato.arquivado === true ? "border-border bg-secondary text-muted-foreground" : (STATUS_CLASSES[contrato.status_contrato ?? "proposta"] || "border-border text-muted-foreground")}`}>
                        {contrato.arquivado === true ? "arquivado" : (contrato.status_contrato ?? "proposta")}
                      </span>
                      {canReadDocuments ? <input
                        type="checkbox"
                        checked={selectedContractIds.includes(contrato.id)}
                        disabled={Boolean(selectedClientId && selectedClientId !== contrato.cliente_id)}
                        onChange={() => toggleContractSelection(contrato)}
                        onClick={(event) => event.stopPropagation()}
                        aria-label={`Selecionar contrato ${contrato.nome_contrato}`}
                        className="h-4 w-4 rounded border-border accent-pink-500 disabled:opacity-30"
                      /> : null}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl border border-border bg-secondary/35 p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Cliente</p>
                      <p className="mt-1 truncate font-semibold text-foreground">{cliente?.nome || "Cliente não encontrado"}</p>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/35 p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Valor</p>
                      <p className="mt-1 font-semibold text-foreground">{formatCurrencyBRL(contrato.valor_mensal ?? 0)}</p>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/35 p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Financeiro</p>
                      <p className="mt-1 truncate font-semibold text-foreground">{!financialSummaryAvailable ? "Consultando..." : financeiroResumo?.status_pagamento || "Sem registro"}</p>
                    </div>
                    <div className="rounded-xl border border-border bg-secondary/35 p-3">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Operação</p>
                      <p className="mt-1 truncate font-semibold text-foreground">{!(recorrente ? cycleDataAvailable : projectDataAvailable) ? "Consultando..." : operacao ? (recorrente ? humanMonthRef(currentMonthRef) : operacao.nome_projeto) : "Não iniciada"}</p>
                    </div>
                  </div>

                  {produto?.nome_produto ? <p className="mt-3 text-xs text-muted-foreground">{produto.nome_produto}</p> : null}

                  <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-3">
                    {cliente ? <Link to={`/os/clientes?cliente=${encodeURIComponent(contrato.cliente_id)}`} onClick={(event) => event.stopPropagation()} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold text-next-cyan">
                      <ExternalLink className="h-3.5 w-3.5" /> Ver cliente
                    </Link> : null}
                    {canUpdateContract && clientDataAvailable && catalogDataAvailable && contrato.status_contrato === "proposta" ? <button
                      type="button"
                      onClick={(event) => handleAbrirAtivacao(event, contrato)}
                      disabled={vigenciaEncerrada}
                      className="col-span-2 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> {vigenciaEncerrada ? "Vigência encerrada" : "Ativar contrato"}
                    </button> : null}
                    {contrato.status_contrato === "ativo" && canCreateFinance && financialSummaryAvailable && clientDataAvailable && !cobrancasGeradas ? <button
                      type="button"
                      onClick={(event) => handleAbrirCobrancasDialog(event, contrato)}
                      disabled={vigenciaEncerrada}
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs font-semibold text-yellow-400 disabled:opacity-50"
                    >
                      <DollarSign className="h-3.5 w-3.5" /> Atualizar cobranças
                    </button> : null}
                    {contrato.status_contrato === "ativo" && recorrente && canCreateCycle && cycleDataAvailable && catalogDataAvailable && !currentCycle ? <button
                      type="button"
                      onClick={(event) => handleAbrirCicloDialog(event, contrato)}
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs font-semibold text-yellow-400"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Criar ciclo faltante
                    </button> : null}
                    {contrato.status_contrato === "ativo" && !recorrente && projectDataAvailable && catalogDataAvailable && !currentProject ? <button
                      type="button"
                      onClick={(event) => handleAbrirAtivacao(event, contrato)}
                      className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs font-semibold text-yellow-400"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Reparar operação
                    </button> : null}
                    {canUpdateContract && contrato.status_contrato !== "encerrado" ? <button
                      type="button"
                      onClick={(event) => { event.stopPropagation(); setTerminationDialog({ contrato, produto, cliente }); }}
                      className="inline-flex min-h-10 items-center justify-center rounded-xl border border-red-500/30 px-3 py-2 text-xs font-semibold text-red-400"
                    >Encerrar</button> : null}
                    {canUpdateContract && contrato.status_contrato === "encerrado" ? <button
                      type="button"
                      onClick={(event) => void handleUndoTermination(event, contrato)}
                      disabled={undoingContractId === contrato.id}
                      className="col-span-2 inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-next-cyan/30 px-3 py-2 text-xs font-semibold text-next-cyan disabled:opacity-50"
                    ><RefreshCw className={`h-3.5 w-3.5 ${undoingContractId === contrato.id ? "animate-spin" : ""}`} />{undoingContractId === contrato.id ? "Restaurando..." : "Desfazer encerramento"}</button> : null}
                    {canDeleteContract && contrato.status_contrato === "encerrado" ? <button
                      type="button"
                      onClick={(event) => handleRequestPermanentDelete(event, contrato)}
                      disabled={deleteContrato.isPending}
                      className="col-span-2 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs font-semibold text-red-400 disabled:opacity-50"
                    ><Trash2 className="h-3.5 w-3.5" />Excluir permanentemente</button> : null}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="os-contract-table hidden overflow-hidden rounded-2xl border border-border bg-card md:block">
            <div className="overflow-x-auto">
            <table className="w-full min-w-[520px]">
              <thead>
                <tr className="border-b border-border">
                  {canReadDocuments ? <th className="w-10 px-3 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Sel.</th> : null}
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Contrato</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Cliente</th>
                  <th className="hidden lg:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Produto</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Status</th>
                  <th className="hidden sm:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Valor</th>
                  <th className="hidden lg:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Financeiro</th>
                  <th className="hidden xl:table-cell px-4 py-3 text-left text-xs font-semibold uppercase tracking-widest text-foreground/40">Operação</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {filteredContracts.map((contrato) => {
                  const cliente = getClienteById(contrato.cliente_id);
                  const produto = getProdutoById(contrato.produto_catalogo_id);
                  const currentCycle = getCurrentCycleByContractId(contrato.id);
                  const currentProject = getProjectByContractId(contrato.id);
                  const recorrente = isRecurringOperation(produto, contrato);
                  const operacao = recorrente ? currentCycle : currentProject;
                  const financeiroResumo = getFinanceiroByContratoId(contrato.id);
                  const cobrancasGeradas = hasCompleteGeneratedSchedule(contrato, cliente, financeiro);
                  const vigenciaEncerrada = isContractTermEnded(contrato);
            
                  return (
                    <tr
                      key={contrato.id}
                      className="os-contract-row border-b border-border transition-colors last:border-0 hover:bg-foreground/[0.02]"
                      onClick={() => { if (canUpdateContract || canReadDocuments) handleEditContract(contrato); }}
                      style={{ cursor: canUpdateContract || canReadDocuments ? "pointer" : "default" }}
                    >
                      {canReadDocuments ? <td className="px-3 py-3 align-top" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedContractIds.includes(contrato.id)}
                          disabled={Boolean(selectedClientId && selectedClientId !== contrato.cliente_id)}
                          onChange={() => toggleContractSelection(contrato)}
                          aria-label={`Selecionar contrato ${contrato.nome_contrato}`}
                          className="h-4 w-4 rounded border-border accent-pink-500 disabled:opacity-30"
                        />
                      </td> : null}
                      <td className="px-4 py-3 align-top">
                        <p className="text-sm font-semibold text-foreground">{contrato.nome_contrato}</p>
                        <p className="text-xs text-muted-foreground">{contrato.codigo_contrato || "—"}</p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="text-sm text-foreground/60 truncate max-w-[120px]">{cliente?.nome || "Cliente não encontrado"}</p>
                        {cliente && (
                          <Link to={`/os/clientes?cliente=${encodeURIComponent(contrato.cliente_id)}`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-[10px] text-next-cyan hover:text-foreground transition-colors">
                            <ExternalLink className="h-2.5 w-2.5" /> Ver cliente
                          </Link>
                        )}
                      </td>
                      <td className="hidden lg:table-cell px-4 py-3 align-top text-sm text-foreground/50">{produto?.nome_produto || "Sem plano vinculado"}</td>
                      <td className="px-4 py-3 align-top">
                        <span className={`rounded-full border px-2 py-1 text-xs capitalize ${contrato.arquivado === true ? "border-border bg-secondary text-muted-foreground" : (STATUS_CLASSES[contrato.status_contrato ?? "proposta"] || "border-border text-muted-foreground")}`}>
                          {contrato.arquivado === true ? "arquivado" : (contrato.status_contrato ?? "proposta")}
                        </span>
                      </td>
                      <td className="hidden sm:table-cell px-4 py-3 align-top">
                        <p className="text-sm font-semibold text-foreground">{formatCurrencyBRL(contrato.valor_mensal ?? 0)}</p>
                        <p className="text-xs text-muted-foreground">Mídia: {formatCurrencyBRL(contrato.verba_anuncio ?? 0)}</p>
                      </td>
                      <td className="hidden lg:table-cell px-4 py-3 align-top">
                        <p className="text-sm text-foreground/60">{!financialSummaryAvailable ? "Consultando..." : financeiroResumo?.status_pagamento || "Sem registro"}</p>
                        <p className="text-xs text-muted-foreground">{financeiroResumo?.dias_para_vencer ?? "—"} dias • {financeiroResumo?.saude_financeira || "—"}</p>
                      </td>
                      <td className="hidden xl:table-cell px-4 py-3 align-top">
                        <p className="text-sm text-foreground/60">{recorrente ? humanMonthRef(currentMonthRef) : "Projeto"}</p>
                        <p className="text-xs text-muted-foreground">{!(recorrente ? cycleDataAvailable : projectDataAvailable) ? "Consultando..." : operacao ? (recorrente ? operacao.nome_ciclo : operacao.nome_projeto) : "Ainda não iniciada"}</p>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <div className={contrato.status_contrato === "encerrado"
                          ? "flex min-w-[168px] flex-col items-stretch gap-1.5"
                          : "flex min-w-max flex-nowrap items-center justify-end gap-2"}>
                          {canUpdateContract && clientDataAvailable && catalogDataAvailable && contrato.status_contrato === "proposta" ? <button
                            type="button"
                            onClick={(event) => handleAbrirAtivacao(event, contrato)}
                            disabled={vigenciaEncerrada}
                            title="Ativa o contrato e prepara Financeiro, Operação e Drive"
                            className="inline-flex min-w-[142px] items-center justify-center gap-2 rounded-xl bg-next-pink px-3 py-2 text-xs font-bold text-white hover:bg-next-pink/90 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> {vigenciaEncerrada ? "Vigência encerrada" : "Ativar contrato"}
                          </button> : null}
                          {contrato.status_contrato === "ativo" && canCreateFinance && financialSummaryAvailable && clientDataAvailable && !cobrancasGeradas ? <button
                            type="button"
                            onClick={(event) => handleAbrirCobrancasDialog(event, contrato)}
                            disabled={vigenciaEncerrada}
                            title="Recuperação: o cronograma financeiro esperado não está completo"
                            className="inline-flex min-w-[142px] items-center justify-center gap-2 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs font-semibold text-yellow-400 disabled:opacity-50"
                          >
                            <DollarSign className="h-3.5 w-3.5" /> Atualizar cobranças
                          </button> : null}
                          {contrato.status_contrato === "ativo" && recorrente && canCreateCycle && cycleDataAvailable && catalogDataAvailable && !currentCycle ? <button
                            type="button"
                            onClick={(event) => handleAbrirCicloDialog(event, contrato)}
                            title="Recuperação: o ciclo deste mês não foi encontrado"
                            className="inline-flex min-w-[142px] items-center justify-center gap-2 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs font-semibold text-yellow-400"
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> Criar ciclo faltante
                          </button> : null}
                          {contrato.status_contrato === "ativo" && !recorrente && projectDataAvailable && catalogDataAvailable && !currentProject ? <button
                            type="button"
                            onClick={(event) => handleAbrirAtivacao(event, contrato)}
                            title="Recuperação: o projeto vinculado ao contrato não foi encontrado"
                            className="inline-flex min-w-[142px] items-center justify-center gap-2 rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2 text-xs font-semibold text-yellow-400"
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> Reparar operação
                          </button> : null}
                          {canUpdateContract && contrato.status_contrato !== "encerrado" ? <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); setTerminationDialog({ contrato, produto, cliente }); }}
                            className="inline-flex items-center rounded-xl border border-red-500/30 px-3 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/10"
                          >Encerrar</button> : null}
                          {canUpdateContract && contrato.status_contrato === "encerrado" ? <button
                            type="button"
                            onClick={(event) => void handleUndoTermination(event, contrato)}
                            disabled={undoingContractId === contrato.id}
                            className="inline-flex items-center gap-1 rounded-xl border border-next-cyan/30 px-3 py-2 text-xs font-semibold text-next-cyan hover:bg-next-cyan/10 disabled:opacity-50"
                            title="Desfaz a rescisão e restaura os mesmos registros operacionais e financeiros"
                          ><RefreshCw className={`h-3.5 w-3.5 ${undoingContractId === contrato.id ? "animate-spin" : ""}`} />{undoingContractId === contrato.id ? "Restaurando..." : "Desfazer encerramento"}</button> : null}
                          {canDeleteContract && contrato.status_contrato === "encerrado" ? <button
                            type="button"
                            onClick={(event) => handleRequestPermanentDelete(event, contrato)}
                            disabled={deleteContrato.isPending}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                            title="Exclui permanentemente apenas se não houver histórico financeiro, operacional ou documental"
                          ><Trash2 className="h-3.5 w-3.5" />Excluir permanentemente</button> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        </>
      )}

      <ContratoModal open={modalOpen} onOpenChange={handleModalChange} contrato={selectedContrato} clientes={clientes} catalogo={catalogo} draftContext={selectedContrato ? null : draftContext} />

      {activationDialog ? (
        <AtivarContratoDialog
          contrato={activationDialog.contrato}
          cliente={activationDialog.cliente}
          produto={activationDialog.produto}
          onClose={() => setActivationDialog(null)}
          onSuccess={async () => { void refetchAll(); }}
        />
      ) : null}

      {cicloDialog && (
        <GerarCicloDialog
          contrato={cicloDialog.contrato}
          cliente={cicloDialog.cliente}
          produto={cicloDialog.produto}
          cicloExistente={cicloDialog.cicloExistente}
          onClose={() => setCicloDialog(null)}
        />
      )}

      {consolidateOpen && selectedContracts.length >= 2 ? (
        <ConsolidarContratosDialog
          contratos={selectedContracts}
          getClienteById={getClienteById}
          getProdutoById={getProdutoById}
          onClose={() => setConsolidateOpen(false)}
        />
      ) : null}

      {cobrancasDialog && (
        <GerarCobrancasDialog
          contrato={cobrancasDialog.contrato}
          produto={cobrancasDialog.produto}
          cliente={cobrancasDialog.cliente}
          onClose={() => setCobrancasDialog(null)}
          onSuccess={() => { setCobrancasDialog(null); void refetchAll(); }}
        />
      )}

      {terminationDialog ? (
        <ContractTerminationDialog
          contrato={terminationDialog.contrato}
          produto={terminationDialog.produto}
          cliente={terminationDialog.cliente}
          onClose={() => setTerminationDialog(null)}
          onSuccess={async () => { setTerminationDialog(null); void refetchAll(); }}
        />
      ) : null}

      <AlertDialog
        open={Boolean(deleteCandidate)}
        onOpenChange={(open) => {
          if (!open && !deleteContrato.isPending) setDeleteCandidate(null);
        }}
      >
        <AlertDialogContent className="border-border bg-card text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este contrato permanentemente?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Esta opção é destinada a contratos criados por engano. O contrato será removido definitivamente e não poderá ser restaurado.
              O servidor só permite a exclusão quando ele está encerrado e não possui financeiro, ciclos, projetos ou documentos vinculados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteCandidate?.contrato ? (
            <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-sm">
              <p className="font-semibold text-foreground">{deleteCandidate.contrato.nome_contrato}</p>
              <p className="mt-1 text-xs text-muted-foreground">{deleteCandidate.contrato.codigo_contrato || "Sem código"}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                Ao confirmar, o servidor verifica o histórico uma única vez. Se houver financeiro, ciclo, projeto ou documento real, a exclusão será bloqueada.
              </p>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={deleteContrato.isPending}
              className="border-border bg-secondary text-foreground hover:bg-secondary/80"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleConfirmPermanentDelete()}
              disabled={deleteContrato.isPending}
              className="bg-red-600 text-white hover:bg-red-600/90 disabled:opacity-50"
            >
              {deleteContrato.isPending ? "Excluindo..." : "Excluir permanentemente"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}