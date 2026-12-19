// @ts-nocheck
import { ListToolbar } from "@/components/os/ListToolbar";
import { appParams } from "@/lib/app-params";
import { getOperationalAccessScope } from "@/services/access/operational-cache";
import { useEffect, useMemo, useRef, useState } from "react";
import { businessDateKey, validDateKey } from "@/features/os/shared/operational-date-range";
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { authorizedDataService } from "@/services/access/access.service";
import { financeiroService } from "@/services/financeiro/financeiro.service";
import {
  arquivarRegistroFinanceiro,
  atualizarDetalhesRegistroFinanceiro,
  atualizarRegistroFinanceiro,
  criarContaManualFinanceira,
  criarRegistroFinanceiro,
  estornarBaixaFinanceira,
  estornarRegistroFinanceiro,
  listarBaixasFinanceiras,
  registrarBaixaFinanceira,
  reabrirRegistroFinanceiro,
} from "@/commands/financeiro/financeiro.commands";
import { formatCurrencyBRL, syncFinancialRecord } from "@/lib/nextos";
import { financialRecordDisplay } from "@/lib/financial-display";
import { matchesOpenReceivableClientSearch } from "@/features/os/financeiro/receivableClientSearch";
import { exportFinanceiroPDF } from "@/features/os/financeiro/exportFinanceiroPDF";
import { exportDrePDF } from "@/features/os/financeiro/exportDrePDF";
import { previewPaymentReceipt, sharePaymentReceipt } from "@/features/os/financeiro/paymentReceipt";
import { findNativeReceiptMovement, presentConfirmedReceipt } from "@/features/os/financeiro/receiptFlow";
import { CashDashboard } from "@/features/os/financeiro/CashDashboard";
import { BatchSettlementDialog } from "@/features/os/financeiro/BatchSettlementDialog";
import { ProfitabilityReport } from "@/features/os/financeiro/ProfitabilityReport";
import { BalanceSheetReport } from "@/features/os/financeiro/BalanceSheetReport";
import {
  calculateDre,
  DRE_CLASS_OPTIONS,
  DRE_PERIOD_OPTIONS,
  dreBreakdownRows,
  formatDrePeriod,
  getDrePeriod,
  selectDreItems,
} from "@/features/os/financeiro/dre";
import { unwrapCommandResult } from "@/services/core/command-result";
import { useAuth } from "@/lib/AuthContext";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CalendarRange,
  Calculator,
  CheckCircle2,
  Download,
  HandCoins,
  Plus,
  ReceiptText,
  Share2,
  MessageCircle,
  Undo2,
  RotateCcw,
  WalletCards,
  X,
} from "lucide-react";
import { FilterDisclosure } from "@/components/os/FilterDisclosure";

const STATUS_C = {
  pendente: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  parcial: "bg-next-cyan/10 text-next-cyan border-next-cyan/20",
  pago: "bg-green-500/10 text-green-400 border-green-500/20",
  atrasado: "bg-red-500/10 text-red-400 border-red-500/20",
  cancelado: "bg-muted text-muted-foreground border-border",
};

const STATUS_LABEL = {
  pendente: "Pendente",
  parcial: "Parcial",
  pago: "Pago",
  atrasado: "Atrasado",
  cancelado: "Cancelado",
};

const VIEW_CONFIG = {
  caixa: {
    title: "Caixa",
    description: "Entradas e saídas já realizadas. Baixas de contas a receber e pagar aparecem aqui automaticamente.",
    icon: WalletCards,
  },
  receber: {
    title: "Cobranças",
    description: "Cobranças previstas e em aberto de contratos, projetos, serviços e lançamentos manuais.",
    icon: HandCoins,
  },
  pagar: {
    title: "Despesas",
    description: "Contas e compromissos com equipe, fornecedores, impostos, ferramentas e demais despesas.",
    icon: ReceiptText,
  },
  relatorios: {
    title: "Resultado do negócio",
    description: "Veja caixa, cobranças, despesas, lucro e rentabilidade em uma única visão.",
    icon: BarChart3,
  },
};

function getView(pathname) {
  if (pathname.endsWith("/receber")) return "receber";
  if (pathname.endsWith("/pagar")) return "pagar";
  if (pathname.endsWith("/relatorios")) return "relatorios";
  return "caixa";
}

function daysUntilDue(date) {
  const due = validDateKey(date);
  if (!due) return 999999;
  return Math.round((Date.parse(due + "T00:00:00Z") - Date.parse(businessDateKey() + "T00:00:00Z")) / 86400000);
}

function formatDateBR(date) {
  if (!date) return "—";
  const match = String(date).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(date);
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatTimeBR(value) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function formatCashDateTime(item) {
  const date = formatDateBR(item.data_pagamento || item.data_vencimento || item.created_date);
  const time = formatTimeBR(item.created_date || item.updated_date);
  return time ? `${date} ${time}` : date;
}

function splitFinancialLabel(label) {
  const text = String(label || "").trim();
  const divider = text.indexOf(" | ");
  if (divider < 0) return { code: text, detail: "" };
  return {
    code: text.slice(0, divider).trim(),
    detail: text.slice(divider + 3).trim(),
  };
}

function settledAmount(item) {
  const total = Math.max(0, Number(item?.total_previsto || 0));
  return Math.min(total, Math.max(0, Number(item?.total_baixado || (item?.status_pagamento === "pago" ? total : 0))));
}

function openBalance(item) {
  const total = Math.max(0, Number(item?.total_previsto || 0));
  if (item?.saldo_aberto !== undefined && item?.saldo_aberto !== null && item?.saldo_aberto !== "" && Number.isFinite(Number(item.saldo_aberto))) {
    return Math.max(0, Number(item.saldo_aberto));
  }
  return Math.max(0, Number((total - settledAmount(item)).toFixed(2)));
}

function realizedAmount(item, hasCashAccess) {
  if (hasCashAccess) return Math.max(0, Number(item?.total_previsto || 0));
  if (item?.status_pagamento === "pago") return Math.max(0, Number(item?.total_previsto || 0));
  return settledAmount(item);
}

function normalizeFinancial(item) {
  const contractLinked = Boolean(item.contrato_id);
  const natureza = item.natureza || (contractLinked ? "conta_receber" : "entrada_avulsa");
  const dueDays = daysUntilDue(item.data_vencimento);
  const settled = settledAmount(item);
  const balance = openBalance(item);
  const statusAtual = ["conta_receber", "conta_pagar"].includes(natureza)
    ? balance <= 0.009
      ? "pago"
      : settled > 0.009
        ? "parcial"
        : !["cancelado"].includes(item.status_pagamento) && dueDays < 0
          ? "atrasado"
          : item.status_pagamento
    : item.status_pagamento;
  return {
    ...item,
    tipo_movimento: item.tipo_movimento || "entrada",
    natureza,
    origem_lancamento: item.origem_lancamento || (contractLinked ? "contrato" : "manual"),
    status_pagamento: statusAtual || "pendente",
    total_baixado: settled,
    saldo_aberto: balance,
    ...((statusAtual === "atrasado" || statusAtual === "parcial") && dueDays < 0 ? {
      dias_para_vencer: dueDays,
      saude_financeira: dueDays < -15 ? "inadimplente" : "atrasado",
    } : {}),
  };
}

function isCashLedgerItem(item) {
  const nature = item.natureza || "";
  if (["entrada_avulsa", "saida_avulsa"].includes(nature)) return true;
  const observations = String(item.observacoes || "");
  return item.status_pagamento === "pago"
    && ["conta_receber", "conta_pagar"].includes(nature)
    && !observations.includes("[CAIXA_BAIXA_SEPARADA]");
}

function sortFinancialItems(list) {
  return [...list].map(normalizeFinancial).sort((a, b) => {
    const aDate = a.data_pagamento || a.data_vencimento || "9999-12-31";
    const bDate = b.data_pagamento || b.data_vencimento || "9999-12-31";
    return String(aDate).localeCompare(String(bDate));
  });
}

function initialForView(view) {
  const today = businessDateKey();
  if (view === "caixa") {
    return {
      tipo_movimento: "entrada",
      natureza: "entrada_avulsa",
      origem_lancamento: "manual",
      status_pagamento: "pago",
      saude_financeira: "em_dia",
      data_pagamento: today,
      data_vencimento: today,
      total_previsto: 0,
    };
  }
  if (view === "pagar") {
    return {
      tipo_movimento: "saida",
      natureza: "conta_pagar",
      origem_lancamento: "manual",
      status_pagamento: "pendente",
      saude_financeira: "em_dia",
      total_previsto: 0,
    };
  }
  return {
    tipo_movimento: "entrada",
    natureza: "conta_receber",
    origem_lancamento: "manual",
    status_pagamento: "pendente",
    saude_financeira: "em_dia",
    total_previsto: 0,
  };
}

export default function OSFinanceiro() {
  const { pathname } = useLocation();
  const view = getView(pathname);
  const config = VIEW_CONFIG[view];
  const { canPerform, canAccessModule, accessProfile, isAdmin } = useAuth();
  const hasCashAccess = canAccessModule("financeiro_caixa");
  const companyPlan = String(accessProfile?.empresa_plano || "").toLowerCase();
  const hasAdvancedReportsAccess = ["business", "interno"].includes(companyPlan);
  const hasBalanceAccess = hasAdvancedReportsAccess;
  const [items, setItems] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [contratos, setContratos] = useState([]);
  const [catalogo, setCatalogo] = useState([]);
  const [projetos, setProjetos] = useState([]);
  const [ciclos, setCiclos] = useState([]);
  const [patrimonios, setPatrimonios] = useState([]);
  const [companyBranding, setCompanyBranding] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const scopeKey = `${accessProfile?.empresa_id || ""}:${view}`;
  const [confirmedScope, setConfirmedScope] = useState("");
  const readVersion = useRef(0);
  const [modal, setModal] = useState(null);
  const [statusFilter, setStatusFilter] = useState("abertos");
  const [clientSearch, setClientSearch] = useState("");
  const [cashMovementFilter, setCashMovementFilter] = useState("todos");
  const settlingId = "";
  const reversingId = "";
  const [reopeningId, setReopeningId] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [batchBusy, setBatchBusy] = useState("");
  const [selectedCashSession, setSelectedCashSession] = useState(null);
  const [settlementModal, setSettlementModal] = useState(null);
  const [batchSettlement, setBatchSettlement] = useState(null);

  const load = async () => {
    const version = ++readVersion.current;
    setLoading(true);
    try {
      const resources = ["Financeiro", "Cliente", "Contrato", "Catalogo", "Projeto", "CicloMensal", ...(hasBalanceAccess ? ["Patrimonio"] : [])];
      const [data, branding] = await Promise.all([
        authorizedDataService.listResources(resources),
        authorizedDataService.getCompanyBranding().catch(() => ({})),
      ]);
      if (version !== readVersion.current) return;
      if (!Array.isArray(data?.Financeiro)) throw new Error("Leitura financeira incompleta.");
      setCompanyBranding(branding || {});
      setItems(sortFinancialItems((data.Financeiro || []).filter((item) => item.arquivado !== true)));
      setClientes((data.Cliente || []).filter((item) => item.arquivado !== true));
      setContratos(data.Contrato || []);
      setCatalogo((data.Catalogo || []).filter((item) => item.arquivado !== true && item.tipo_item !== "produto"));
      setProjetos((data.Projeto || []).filter((item) => item.arquivado !== true));
      setCiclos((data.CicloMensal || []).filter((item) => item.arquivado !== true));
      setPatrimonios(hasBalanceAccess ? (data.Patrimonio || []).filter((item) => item.arquivado !== true) : []);
      setConfirmedScope(scopeKey);
      setLoadError(false);
    } catch {
      if (version === readVersion.current) setLoadError(true);
    } finally {
      if (version === readVersion.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (["receber", "pagar"].includes(view)) setStatusFilter("abertos");
    setClientSearch("");
    setSelectedIds([]);
    setModal(null);
    setSettlementModal(null);
    setBatchSettlement(null);
    setSelectedCashSession(null);
    void load();
    return () => { readVersion.current += 1; };
  }, [view, accessProfile?.empresa_id]);

  const totals = useMemo(() => {
    const realized = items.filter((item) => hasCashAccess
      ? item.status_pagamento === "pago" && isCashLedgerItem(item)
      : ["conta_receber", "conta_pagar"].includes(item.natureza) && ["pago", "parcial"].includes(item.status_pagamento) && settledAmount(item) > 0);
    const entradas = realized.filter((item) => item.tipo_movimento === "entrada")
      .reduce((sum, item) => sum + realizedAmount(item, hasCashAccess), 0);
    const saidas = realized.filter((item) => item.tipo_movimento === "saida")
      .reduce((sum, item) => sum + realizedAmount(item, hasCashAccess), 0);
    const receber = items.filter((item) => item.natureza === "conta_receber" && !["pago", "cancelado"].includes(item.status_pagamento))
      .reduce((sum, item) => sum + openBalance(item), 0);
    const pagar = items.filter((item) => item.natureza === "conta_pagar" && !["pago", "cancelado"].includes(item.status_pagamento))
      .reduce((sum, item) => sum + openBalance(item), 0);
    const vencidoReceber = items.filter((item) => item.natureza === "conta_receber" && !["pago", "cancelado"].includes(item.status_pagamento) && daysUntilDue(item.data_vencimento) < 0)
      .reduce((sum, item) => sum + openBalance(item), 0);
    const vencidoPagar = items.filter((item) => item.natureza === "conta_pagar" && !["pago", "cancelado"].includes(item.status_pagamento) && daysUntilDue(item.data_vencimento) < 0)
      .reduce((sum, item) => sum + openBalance(item), 0);
    return { entradas, saidas, saldo: entradas - saidas, receber, pagar, vencidoReceber, vencidoPagar };
  }, [items, hasCashAccess]);

  const clientsById = useMemo(() => new Map(clientes.map((client) => [String(client.id), client])), [clientes]);
  const contractsById = useMemo(() => new Map(contratos.map((contract) => [String(contract.id), contract])), [contratos]);
  const clientQuery = view === "receber" ? clientSearch.trim() : "";

  const filtered = useMemo(() => items.filter((item) => {
    if (view === "caixa") {
      if (item.status_pagamento !== "pago" || !isCashLedgerItem(item)) return false;
      return cashMovementFilter === "todos" || item.tipo_movimento === cashMovementFilter;
    }

    if (view === "relatorios") return false;
    if (view === "receber" && item.natureza !== "conta_receber") return false;
    if (view === "pagar" && item.natureza !== "conta_pagar") return false;
    if (view === "receber" && clientQuery
      && !matchesOpenReceivableClientSearch(item, clientQuery, clientsById, contractsById)) return false;

    if (statusFilter === "abertos") return !["pago", "cancelado"].includes(item.status_pagamento);
    if (statusFilter === "vencidos") return !["pago", "cancelado"].includes(item.status_pagamento) && daysUntilDue(item.data_vencimento) < 0;
    if (statusFilter !== "todos") return item.status_pagamento === statusFilter;
    return true;
  }), [items, view, statusFilter, cashMovementFilter, clientQuery, clientsById, contractsById]);

  const handleMarkPaid = (event, item) => {
    event.stopPropagation();
    setSettlementModal(item);
  };

  const handleReverse = (event, item) => {
    event.stopPropagation();
    setSettlementModal(item);
  };

  const selectedItems = useMemo(() => items.filter((item) => selectedIds.includes(item.id)), [items, selectedIds]);
  const selectedOpenItems = useMemo(() => selectedItems.filter((item) => !["pago", "cancelado"].includes(item.status_pagamento)), [selectedItems]);
  const selectedCancelledItems = useMemo(() => selectedItems.filter((item) => item.status_pagamento === "cancelado"), [selectedItems]);
  const selectedTotal = useMemo(() => selectedItems.reduce((sum, item) => sum + (["pago", "cancelado"].includes(item.status_pagamento) ? Number(item.total_previsto || 0) : openBalance(item)), 0), [selectedItems]);

  const toggleSelected = (id) => setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  const toggleAllVisible = () => setSelectedIds((current) => {
    const visibleIds = filtered.map((item) => item.id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => current.includes(id));
    return allVisibleSelected
      ? current.filter((id) => !visibleIds.includes(id))
      : [...new Set([...current, ...visibleIds])];
  });

  const ensureReopenAllowed = async (item) => {
    if (item.contrato_id) {
      const contrato = await authorizedDataService.getRecord("Contrato", item.contrato_id);
      if (!contrato || contrato.arquivado === true || contrato.status_contrato === "encerrado") {
        throw new Error("Esta conta pertence a um contrato encerrado ou arquivado. Desfaça o encerramento do contrato antes de reabrir a cobrança.");
      }
    }
    if (item.ciclo_mensal_id) {
      const ciclo = await authorizedDataService.getRecord("CicloMensal", item.ciclo_mensal_id);
      if (!ciclo || ciclo.arquivado === true) {
        throw new Error("Esta conta pertence a um ciclo arquivado. Restaure o ciclo antes de reabrir a cobrança.");
      }
    }
    if (item.projeto_id) {
      const projeto = await authorizedDataService.getRecord("Projeto", item.projeto_id);
      if (!projeto || projeto.arquivado === true) {
        throw new Error("Esta conta pertence a um projeto arquivado. Restaure o projeto antes de reabrir a cobrança.");
      }
    }
  };

  const handleReopen = async (event, item) => {
    event.stopPropagation();
    if (!window.confirm(`Reabrir ${formatCurrencyBRL(item.total_previsto)}? O mesmo lançamento será preservado e voltará para pendente ou atrasado conforme o vencimento.`)) return;
    setReopeningId(item.id);
    try {
      await ensureReopenAllowed(item);
      const today = businessDateKey();
      const updated = unwrapCommandResult(await reabrirRegistroFinanceiro(item.id, today));
      setItems((current) => current.map((record) => record.id === item.id ? { ...record, ...updated } : record));
      toast.success("Conta reaberta com sucesso.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível reabrir a conta.");
    } finally {
      setReopeningId("");
    }
  };

  const handleBatchReopen = async () => {
    if (!selectedCancelledItems.length) return;
    if (!window.confirm(`Reabrir ${selectedCancelledItems.length} conta(s) cancelada(s)? Os mesmos registros serão preservados, sem criar novas cobranças.`)) return;
    setBatchBusy("reopen");
    try {
      const today = businessDateKey();
      const results = await Promise.allSettled(selectedCancelledItems.map(async (item) => {
        await ensureReopenAllowed(item);
        return unwrapCommandResult(await reabrirRegistroFinanceiro(item.id, today));
      }));
      const updates = new Map();
      const failedIds = new Set();
      results.forEach((result, index) => {
        const id = selectedCancelledItems[index].id;
        if (result.status === "fulfilled") updates.set(id, result.value);
        else failedIds.add(id);
      });
      setItems((current) => current.map((record) => updates.has(record.id) ? { ...record, ...updates.get(record.id) } : record));
      setSelectedIds((current) => current.filter((id) => failedIds.has(id)));
      if (failedIds.size) toast.error(`${updates.size} conta(s) reaberta(s), mas ${failedIds.size} ficaram bloqueadas. As bloqueadas continuam selecionadas.`);
      else toast.success(`${updates.size} conta(s) reaberta(s) com sucesso.`);
    } finally {
      setBatchBusy("");
    }
  };

  const handleBatchCancel = async () => {
    if (!selectedOpenItems.length) return;
    const partiallySettled = selectedOpenItems.filter((item) => settledAmount(item) > 0.009);
    if (partiallySettled.length) {
      toast.error("Contas com baixa parcial não podem ser canceladas diretamente. Estorne as baixas primeiro.");
      return;
    }
    const total = selectedOpenItems.reduce((sum, item) => sum + openBalance(item), 0);
    if (!window.confirm(`Cancelar ${selectedOpenItems.length} conta(s) em aberto, totalizando ${formatCurrencyBRL(total)}? Os registros serão preservados como cancelados e não irão para o caixa.`)) return;
    setBatchBusy("cancel");
    try {
      const today = businessDateKey();
      const cancelOperationId = `manual-lote:${globalThis.crypto.randomUUID()}`;
      const ids = new Set(selectedOpenItems.map((item) => item.id));
      const results = await Promise.allSettled(selectedOpenItems.map((item) => {
        const observations = String(item.observacoes || "");
        return atualizarRegistroFinanceiro(item.id, {
          status_pagamento: "cancelado",
          data_pagamento: "",
          cancelamento_origem: "manual",
          cancelamento_operacao_id: cancelOperationId,
          cancelamento_reversivel: false,
          status_antes_cancelamento: item.status_pagamento === "parcial" ? "parcial" : item.status_pagamento === "atrasado" ? "atrasado" : "pendente",
          cancelado_em: new Date().toISOString(),
          restaurado_em: "",
          observacoes: `${observations}${observations ? "\n" : ""}Cancelado em ${today} por ação em lote.`,
        }).then(unwrapCommandResult);
      }));
      const failedIds = new Set(results.map((result, index) => result.status === "rejected" ? selectedOpenItems[index].id : "").filter(Boolean));
      const succeededIds = new Set([...ids].filter((id) => !failedIds.has(id)));
      setItems((current) => current.map((item) => succeededIds.has(item.id)
        ? { ...item, status_pagamento: "cancelado", data_pagamento: "" }
        : item));
      setSelectedIds((current) => current.filter((id) => failedIds.has(id)));
      if (failedIds.size) {
        toast.error(`${succeededIds.size} conta(s) cancelada(s), mas ${failedIds.size} falharam. As que falharam continuam selecionadas para tentar novamente.`);
      } else {
        toast.success(`${succeededIds.size} conta(s) cancelada(s).`);
      }
    } catch (error) {
      toast.error(error?.message || "Não foi possível cancelar as contas selecionadas.");
    } finally {
      setBatchBusy("");
    }
  };

  return (
    <div className="os-page">
      {loadError || loading || confirmedScope !== scopeKey ? (
        <>
          <ListToolbar title={config.title} />
          {loadError ? <div role="alert" className="rounded-xl border border-border bg-card p-5">
            <p className="text-sm font-semibold">Não foi possível carregar o financeiro.</p>
            <p className="mt-1 text-xs text-muted-foreground">Os valores não foram confirmados. Nenhum lançamento foi alterado por esta leitura.</p>
            <button type="button" disabled={loading} onClick={() => void load()} className="mt-3 rounded-lg border border-border px-3 py-2 text-sm font-semibold">{loading ? "Consultando..." : "Tentar novamente"}</button>
          </div> : <Loading />}
        </>
      ) : (
        <>
      <ListToolbar title={config.title}
        search={clientSearch}
        onSearchChange={view === "receber" ? (value) => {
          setClientSearch(value);
          if (!clientSearch.trim() && value.trim()) setStatusFilter("abertos");
          setSelectedIds([]);
        } : undefined}
        searchLabel="Buscar cliente por nome CPF ou CNPJ"
        onClearSearch={view === "receber" && clientSearch ? () => { setClientSearch(""); setSelectedIds([]); } : undefined}
        clearSearchLabel="Limpar busca de cliente"
        actions={<>
          {view === "pagar" && canPerform("create", "Financeiro") ? <Link to="/os/financeiro/simulador" className="os-toolbar-icon" aria-label="Simulador" title="Simulador"><Calculator className="h-4 w-4" /></Link> : null}
          {["receber", "pagar"].includes(view) ? (<button
              type="button"
              onClick={() => void exportFinanceiroPDF({
                view,
                items: filtered,
                clientes,
                contratos,
                projetos,
                filterLabel: ({ abertos: "Em aberto", vencidos: "Vencidos", pendente: "Pendentes", parcial: "Parciais", pago: "Baixados", cancelado: "Cancelados" })[statusFilter],
                company: { ...companyBranding, nome: accessProfile?.empresa_nome || "" },
              })}
              className="os-toolbar-icon" aria-label="Baixar PDF"
              title="Baixar PDF com os lançamentos do status selecionado"
            >
              <Download className="h-4 w-4" />


            </button>) : null}
          {view !== "relatorios" && canPerform("create", "Financeiro") ? <button type="button" aria-label={view === "caixa" ? "Novo lançamento" : view === "receber" ? "Nova cobrança" : "Nova despesa"} onClick={() => setModal(initialForView(view))} className="os-toolbar-primary os-action-finance"><Plus className="h-4 w-4" /> {view === "caixa" ? "Novo lançamento" : view === "receber" ? "Nova cobrança" : "Nova despesa"}</button> : null}
        </>}
        controls={view === "caixa" ? (<FilterDisclosure activeCount={cashMovementFilter !== "todos" ? 1 : 0} onClear={() => setCashMovementFilter("todos")}>
              <select value={cashMovementFilter} onChange={(event) => setCashMovementFilter(event.target.value)} className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm sm:max-w-xs">
                <option value="todos">Todos</option>
                <option value="entrada">Entradas</option>
                <option value="saida">Saídas</option>
              </select>
            </FilterDisclosure>) : view === "relatorios" ? null : (<FilterDisclosure  label="Status" activeCount={statusFilter !== "abertos" ? 1 : 0} onClear={() => {
              setStatusFilter("abertos");
              setSelectedIds([]);
            }}>
              <select value={statusFilter} onChange={(event) => {
                setStatusFilter(event.target.value);
                setSelectedIds([]);
              }} className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm">
                <option value="abertos">Abertos</option>
                <option value="vencidos">Vencidos</option>
                <option value="pendente">Pendentes</option>
                <option value="parcial">Parciais</option>
                <option value="pago" disabled={Boolean(clientQuery)}>Baixados</option>
                <option value="cancelado" disabled={Boolean(clientQuery)}>Cancelados</option>
              </select>
            </FilterDisclosure>)}
      />

      {view === "receber" ? (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3">
          <Metric label="A receber" value={formatCurrencyBRL(totals.receber)} active={statusFilter === "abertos"} onClick={() => { setStatusFilter("abertos"); setSelectedIds([]); }} />
          <Metric label="Vencido" value={formatCurrencyBRL(totals.vencidoReceber)} active={statusFilter === "vencidos"} onClick={() => { setStatusFilter("vencidos"); setSelectedIds([]); }} />
        </div>
      ) : view === "pagar" ? (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3">
          <Metric label="A pagar" value={formatCurrencyBRL(totals.pagar)} active={statusFilter === "abertos"} onClick={() => { setStatusFilter("abertos"); setSelectedIds([]); }} />
          <Metric label="Vencido" value={formatCurrencyBRL(totals.vencidoPagar)} active={statusFilter === "vencidos"} onClick={() => { setStatusFilter("vencidos"); setSelectedIds([]); }} />
        </div>
      ) : null}

      {view === "relatorios" ? (
        <Relatorios
          items={items}
          totals={totals}
          hasCashAccess={hasCashAccess}
          hasAdvancedReportsAccess={hasAdvancedReportsAccess}
          hasBalanceAccess={hasBalanceAccess}
          clientes={clientes}
          projetos={projetos}
          ciclos={ciclos}
          patrimonios={patrimonios}
          company={{ ...companyBranding, nome: accessProfile?.empresa_nome || "" }}
          canManageAssets={hasBalanceAccess && canPerform("create", "Patrimonio")}
          onAssetsChanged={load}
        />
      ) : view === "caixa" ? (
        <>

          {loading ? <Loading /> : <CashDashboard items={items} onOpenSession={setSelectedCashSession} />}
        </>
      ) : (
        <>

          {view === "receber" && clientQuery && !loading ? (
            <p role="status" className="mb-4 text-xs text-muted-foreground">
              {filtered.length} {filtered.length === 1 ? "débito" : "débitos"} em aberto encontrado{filtered.length === 1 ? "" : "s"} ·
              {" "}Saldo exibido: <strong className="text-foreground">{formatCurrencyBRL(filtered.reduce((sum, item) => sum + openBalance(item), 0))}</strong>
            </p>
          ) : null}

          {selectedIds.length > 0 && ["receber", "pagar"].includes(view) ? (
            <div role="region" aria-label="Ações dos lançamentos selecionados" className="os-finance-selection fixed bottom-4 left-4 right-4 z-40 mb-3 rounded-xl border border-next-pink/35 bg-card p-3 shadow-lg md:static md:shadow-none">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground">{selectedIds.length} selecionada(s) · {formatCurrencyBRL(selectedTotal)}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px]">
                    <button type="button" onClick={toggleAllVisible} className="font-semibold text-next-cyan hover:underline">
                      {filtered.length > 0 && filtered.every((item) => selectedIds.includes(item.id)) ? "Desmarcar todos" : "Selecionar todos"}
                    </button>
                    <button type="button" onClick={() => setSelectedIds([])} className="font-semibold text-muted-foreground hover:text-foreground">Limpar seleção</button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canPerform("update", "Financeiro") && selectedItems.length === selectedOpenItems.length && selectedOpenItems.length > 0 && selectedOpenItems.every(item => openBalance(item) > 0.009) ? <button type="button" onClick={() => setBatchSettlement(selectedOpenItems.map(item => ({ ...item, saldo_aberto: openBalance(item) })))} disabled={Boolean(batchBusy)} className="rounded-xl bg-next-pink px-4 py-2 text-xs font-bold text-white disabled:opacity-40">{view === "receber" ? "Receber em lote" : "Pagar em lote"}</button> : null}
                  {canPerform("update", "Financeiro") && selectedCancelledItems.length ? <button type="button" onClick={() => void handleBatchReopen()} disabled={Boolean(batchBusy)} className="rounded-xl border border-next-cyan/20 bg-next-cyan/10 px-3 py-2 text-xs font-semibold text-next-cyan disabled:opacity-40">{batchBusy === "reopen" ? "Reabrindo..." : `Reabrir ${selectedCancelledItems.length}`}</button> : null}
                  {canPerform("update", "Financeiro") && selectedOpenItems.length ? <button type="button" onClick={() => void handleBatchCancel()} disabled={Boolean(batchBusy)} className="rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-400 disabled:opacity-40">{batchBusy === "cancel" ? "Cancelando..." : `Cancelar ${selectedOpenItems.length}`}</button> : null}
                  <button type="button" onClick={() => setSelectedIds([])} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border text-muted-foreground hover:text-foreground" aria-label="Fechar ações em lote"><X className="h-4 w-4" /></button>
                </div>
              </div>
            </div>
          ) : null}

          {loading ? <Loading /> : filtered.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">{view === "receber" && clientQuery ? "Nenhum débito em aberto encontrado para este cliente." : "Nenhum lançamento encontrado."}</div>
          ) : (
            <FinancialTable
              items={filtered}
              view={view}
              clientes={clientes}
              contratos={contratos}
              catalogo={catalogo}
              projetos={projetos}
              settlingId={settlingId}
              reversingId={reversingId}
              reopeningId={reopeningId}
              onOpen={setModal}
              onMarkPaid={handleMarkPaid}
              onReverse={handleReverse}
              onReopen={handleReopen}
              selectedIds={selectedIds}
              onToggleSelected={toggleSelected}
              onToggleAll={toggleAllVisible}
            />
          )}
        </>
      )}

      {selectedCashSession ? (
        <div className="os-modal-overlay fixed inset-0 z-[70] overflow-y-auto bg-black/80 p-3 backdrop-blur-sm sm:p-5" onClick={() => setSelectedCashSession(null)}>
          <div className="os-modal-panel mx-auto my-2 w-full max-w-7xl overflow-hidden rounded-3xl border border-border bg-background shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border bg-card px-5 py-4 sm:px-6">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-black">Caixa {formatDateBR(selectedCashSession.date)}</h2>
                  <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide ${selectedCashSession.status === "aberto" ? "border-green-500/20 bg-green-500/10 text-green-400" : "border-border bg-muted text-muted-foreground"}`}>
                    {selectedCashSession.status}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {selectedCashSession.movements.length ? `${selectedCashSession.movements.length} lançamento(s) neste caixa.` : "Não houve movimentação neste dia."}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void exportFinanceiroPDF({
                    view: "caixa",
                    items: selectedCashSession.movements,
                    clientes,
                    contratos,
                    projetos,
                    filterLabel: `Caixa diário · ${formatDateBR(selectedCashSession.date)}`,
                    company: { ...companyBranding, nome: accessProfile?.empresa_nome || "" },
                  })}
                  className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold hover:border-next-cyan/30 hover:bg-foreground/[0.04]"
                >
                  <Download className="h-4 w-4 text-next-cyan" /> Baixar histórico em PDF
                </button>
                <button type="button" onClick={() => setSelectedCashSession(null)} className="rounded-xl border border-border p-2 text-muted-foreground hover:text-foreground" aria-label="Fechar caixa">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-b border-border bg-card/50 p-4 sm:grid-cols-3 sm:p-5">
              <Metric label="Entradas" value={formatCurrencyBRL(selectedCashSession.entradas)} />
              <Metric label="Saídas" value={formatCurrencyBRL(selectedCashSession.saidas)} />
              <Metric label="Saldo" value={formatCurrencyBRL(selectedCashSession.saldo)} />
            </div>

            <div className="p-4 sm:p-5">
              {selectedCashSession.movements.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
                  Não houve movimentação neste dia.
                </div>
              ) : (
                <FinancialTable
                  items={selectedCashSession.movements}
                  view="caixa"
                  clientes={clientes}
                  contratos={contratos}
                  catalogo={catalogo}
                  projetos={projetos}
                  settlingId=""
                  reversingId=""
                  reopeningId=""
                  onOpen={setModal}
                  onMarkPaid={handleMarkPaid}
                  onReverse={handleReverse}
                  onReopen={handleReopen}
                  selectedIds={[]}
                  onToggleSelected={() => {}}
                  onToggleAll={() => {}}
                />
              )}
            </div>
          </div>
        </div>
      ) : null}

        </>
      )}

      {batchSettlement ? <BatchSettlementDialog accounts={batchSettlement} view={view} empresaId={accessProfile?.empresa_id || ""} clients={clientes} company={{ ...companyBranding, nome: accessProfile?.empresa_nome || "" }} onRefresh={() => void load()} onClose={() => { setBatchSettlement(null); setSelectedIds([]); void load(); }} /> : null}

      {/* O histórico e o recibo confirmado não são desmontados durante uma recarga da lista. */}
      {settlementModal ? (
        <FinancialSettlementModal
          item={settlementModal}
          empresaId={accessProfile?.empresa_id || ""}
          clientes={clientes}
          contratos={contratos}
          catalogo={catalogo}
          company={{ ...companyBranding, nome: accessProfile?.empresa_nome || "" }}
          onClose={(hadConfirmedAction = false) => {
            setSettlementModal(null);
            if (hadConfirmedAction) setModal(null);
          }}
          onChanged={async () => {
            void load();
            const refreshed = await authorizedDataService.getRecord("Financeiro", settlementModal.id).catch(() => null);
            if (refreshed?.id) setSettlementModal((current) => (
              current?.id === refreshed.id ? normalizeFinancial(refreshed) : current
            ));
          }}
        />
      ) : null}

      {modal ? (
        <FinanceiroModal
          item={modal.id ? modal : null}
          initial={modal}
          view={view}
          clientes={clientes}
          contratos={contratos}
          projetos={projetos}
          isAdmin={isAdmin}
          onClose={() => setModal(null)}
          onSave={load}
        />
      ) : null}
    </div>
  );
}

function FinancialTable({ items, view, clientes, contratos, catalogo = [], projetos, settlingId, reversingId, reopeningId, onOpen, onMarkPaid, onReverse, onReopen, selectedIds, onToggleSelected, onToggleAll }) {
  const selectable = ["receber", "pagar"].includes(view) && items.some((item) => item.status_pagamento !== "pago");
  const renderActions = (item, entrada, compact = false) => (
    <div className={compact ? "grid grid-cols-2 gap-2" : "flex gap-2"}>
      {view !== "caixa" && !["pago", "cancelado"].includes(item.status_pagamento) ? (
        <button
          onClick={(event) => void onMarkPaid(event, item)}
          disabled={settlingId === item.id}
          className={compact ? "inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-green-500/20 bg-green-500/10 px-3 py-2 text-xs font-semibold text-green-400 disabled:opacity-40" : "inline-flex items-center gap-1 text-xs text-green-400 disabled:cursor-not-allowed disabled:opacity-40"}
          title={entrada ? "Dar baixa como recebido" : "Dar baixa como pago"}
        >
          <CheckCircle2 className="h-4 w-4" /> {settlingId === item.id ? "Abrindo..." : (entrada ? "Receber" : "Pagar")}
        </button>
      ) : null}
      {["receber", "pagar"].includes(view) && settledAmount(item) > 0.009 && item.status_pagamento !== "cancelado" && !String(item.registro_financeiro || "").startsWith("ESTORNO | ") ? (
        <button
          onClick={(event) => void onReverse(event, item)}
          disabled={reversingId === item.id}
          className={compact ? `inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-400 disabled:opacity-40 ${item.status_pagamento === "pago" ? "col-span-2" : ""}` : "inline-flex items-center gap-1 text-xs text-amber-400 disabled:cursor-not-allowed disabled:opacity-40"}
          title="Abrir o histórico e estornar um recebimento ou pagamento específico"
        >
          <Undo2 className={`h-4 w-4 ${reversingId === item.id ? "animate-spin" : ""}`} />
          {reversingId === item.id ? "Abrindo..." : "Estornar"}
        </button>
      ) : null}
      {["receber", "pagar"].includes(view) && item.status_pagamento === "cancelado" ? (
        <button
          onClick={(event) => void onReopen(event, item)}
          disabled={reopeningId === item.id}
          className={compact ? "col-span-2 inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-next-cyan/20 bg-next-cyan/10 px-3 py-2 text-xs font-semibold text-next-cyan disabled:opacity-40" : "inline-flex items-center gap-1 text-xs text-next-cyan disabled:cursor-not-allowed disabled:opacity-40"}
          title="Reabrir a mesma conta, sem criar outro lançamento"
        >
          <RotateCcw className={`h-4 w-4 ${reopeningId === item.id ? "animate-spin" : ""}`} />
          {reopeningId === item.id ? "Reabrindo..." : "Reabrir"}
        </button>
      ) : null}
    </div>
  );

  return (
    <>
      <div className="space-y-3 md:hidden">
        {items.map((item) => {
          const entrada = item.tipo_movimento === "entrada";
          const projeto = projetos.find((p) => p.id === item.projeto_id);
          const contrato = contratos.find((c) => c.id === item.contrato_id);
          const cliente = clientes.find((c) => c.id === item.cliente_id);
          const produto = catalogo.find((p) => p.id === contrato?.produto_catalogo_id);
          const display = financialRecordDisplay({ item, client: cliente, contract: contrato, product: produto, project: projeto });
          const originLabel = projeto?.nome_projeto || contrato?.nome_contrato || item.categoria || "—";
          return (
            <article
              key={item.id}
              onClick={() => onOpen(item)}
              className={`os-finance-entry rounded-xl border bg-card p-3 ${selectedIds.includes(item.id) ? "border-next-pink/40 bg-next-pink/[0.04]" : "border-border"}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <span className={`inline-flex items-center gap-1 text-xs font-semibold ${entrada ? "text-green-400" : "text-red-400"}`}>
                    {entrada ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                    {entrada ? "Entrada" : "Saída"}
                  </span>
                  <button type="button" onClick={(event) => {event.stopPropagation(); onOpen(item);}} className="mt-1 block min-h-11 w-full break-words text-left text-sm font-semibold leading-snug text-foreground">{display.title || "Lançamento"}</button>
                  {display.detail ? <p className="mt-1 break-words text-sm font-medium leading-snug text-foreground/90">{display.detail}</p> : null}
                  {display.contractCode ? <p className="mt-1 truncate text-[11px] text-muted-foreground">Contrato {display.contractCode}</p> : null}
                </div>
                <div className="shrink-0 text-right">
                  {selectable ? (
                    <label className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-secondary/35" onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${item.registro_financeiro || item.id}`}
                        checked={selectedIds.includes(item.id)}
                        onChange={() => onToggleSelected(item.id)}
                        className="h-4 w-4 accent-pink-500"
                      />
                    </label>
                  ) : null}
                  {view !== "caixa" ? <span className={`block rounded-full border px-2 py-1 text-[11px] ${STATUS_C[item.status_pagamento] || "border-border"}`}>{STATUS_LABEL[item.status_pagamento] || item.status_pagamento || "Pendente"}</span> : null}
                </div>
              </div>

              <div className="os-finance-entry-details mt-2 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-border bg-secondary/35 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Valor</p>
                  <p className="mt-1 font-black text-foreground">{formatCurrencyBRL(item.total_previsto)}</p>
                  {view !== "caixa" && settledAmount(item) > 0.009 ? (
                    <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                      Baixado {formatCurrencyBRL(settledAmount(item))} · Saldo <strong className="text-foreground">{formatCurrencyBRL(openBalance(item))}</strong>
                    </p>
                  ) : null}
                </div>
                <div className="rounded-xl border border-border bg-secondary/35 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{view === "caixa" ? "Data / hora" : "Vencimento"}</p>
                  <p className="mt-1 font-semibold text-foreground">{view === "caixa" ? formatCashDateTime(item) : formatDateBR(item.data_vencimento)}</p>
                </div>
                {view !== "receber" ? (
                  <div className="col-span-2 rounded-xl border border-border bg-secondary/35 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Origem</p>
                    <p className="mt-1 break-words font-semibold text-foreground">{item.origem_lancamento?.replaceAll("_", " ") || "manual"} · {originLabel}</p>
                  </div>
                ) : null}
              </div>

              {view !== "caixa" ? (
                <div className="mt-3 border-t border-border pt-3" onClick={(event) => event.stopPropagation()}>
                  {item.natureza ? <p className="mb-2 text-[10px] uppercase tracking-wider text-muted-foreground">{item.natureza.replaceAll("_", " ")}</p> : null}
                  {renderActions(item, entrada, true)}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      <div className="os-finance-table hidden overflow-hidden rounded-2xl border border-border bg-card md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr className="border-b border-border text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                {selectable ? <th className="w-10 px-4 py-3"><input type="checkbox" aria-label="Selecionar todos os lançamentos visíveis" checked={items.length > 0 && items.every((item) => selectedIds.includes(item.id))} onChange={onToggleAll} className="h-4 w-4 accent-pink-500" /></th> : null}
                <th className="px-4 py-3">Movimento</th>
                <th className="px-4 py-3">Lançamento</th>
                <th className="px-4 py-3">Origem</th>
                <th className="px-4 py-3">Valor</th>
                <th className="whitespace-nowrap px-4 py-3">{view === "caixa" ? "Data / hora" : "Vencimento"}</th>
                {view !== "caixa" ? <th className="px-4 py-3">Status</th> : null}
                {view !== "caixa" ? <th className="px-4 py-3" /> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const entrada = item.tipo_movimento === "entrada";
                const projeto = projetos.find((p) => p.id === item.projeto_id);
                const contrato = contratos.find((c) => c.id === item.contrato_id);
                const cliente = clientes.find((c) => c.id === item.cliente_id);
                const produto = catalogo.find((p) => p.id === contrato?.produto_catalogo_id);
                const display = financialRecordDisplay({ item, client: cliente, contract: contrato, product: produto, project: projeto });
                return (
                  <tr key={item.id} onClick={() => onOpen(item)} className={`os-finance-row cursor-pointer border-b border-border last:border-0 hover:bg-foreground/[0.02] ${selectedIds.includes(item.id) ? "bg-next-pink/[0.04]" : ""}`}>
                    {selectable ? <td className="w-10 px-4 py-3"><input type="checkbox" aria-label={`Selecionar ${item.registro_financeiro || item.id}`} checked={selectedIds.includes(item.id)} onChange={() => onToggleSelected(item.id)} onClick={(event) => event.stopPropagation()} className="h-4 w-4 accent-pink-500" /></td> : null}
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${entrada ? "text-green-400" : "text-red-400"}`}>
                        {entrada ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                        {entrada ? "Entrada" : "Saída"}
                      </span>
                      {view !== "caixa" ? <p className="mt-1 text-[10px] text-muted-foreground">{item.natureza?.replaceAll("_", " ")}</p> : null}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-sm font-semibold">{display.title}</p>
                      {display.detail ? <p className="mt-0.5 text-sm font-medium leading-snug">{display.detail}</p> : null}
                      {display.contractCode ? <p className="mt-0.5 text-xs text-muted-foreground">Contrato {display.contractCode}</p> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <p>{item.origem_lancamento?.replaceAll("_", " ")}</p>
                      <p>{projeto?.nome_projeto || contrato?.nome_contrato || item.categoria || "—"}</p>
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      <p>{formatCurrencyBRL(item.total_previsto)}</p>
                      {view !== "caixa" && settledAmount(item) > 0.009 ? (
                        <p className="mt-1 whitespace-nowrap text-[10px] font-medium text-muted-foreground">
                          Baixado {formatCurrencyBRL(settledAmount(item))} · Saldo {formatCurrencyBRL(openBalance(item))}
                        </p>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-sm text-muted-foreground">{view === "caixa" ? formatCashDateTime(item) : formatDateBR(item.data_vencimento)}</td>
                    {view !== "caixa" ? <td className="px-4 py-3"><span className={`rounded-full border px-2 py-1 text-xs ${STATUS_C[item.status_pagamento] || "border-border"}`}>{STATUS_LABEL[item.status_pagamento] || item.status_pagamento || "Pendente"}</span></td> : null}
                    {view !== "caixa" ? <td className="px-4 py-3">{renderActions(item, entrada)}</td> : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Relatorios({ items, totals, hasCashAccess, hasAdvancedReportsAccess, hasBalanceAccess, clientes, projetos, ciclos, patrimonios, company = {}, canManageAssets, onAssetsChanged }) {
  const [dreMode, setDreMode] = useState("realizado");
  const [periodPreset, setPeriodPreset] = useState("mes");
  const [referenceMonth, setReferenceMonth] = useState(businessDateKey().slice(0, 7));
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const byRevenueOrigin = useMemo(() => groupValues(
    items.filter((item) => item.tipo_movimento === "entrada" && (hasCashAccess
      ? item.status_pagamento === "pago" && isCashLedgerItem(item)
      : item.natureza === "conta_receber" && ["pago", "parcial"].includes(item.status_pagamento) && settledAmount(item) > 0)),
    (item) => item.origem_lancamento || "manual",
    (item) => realizedAmount(item, hasCashAccess),
  ), [items, hasCashAccess]);
  const byExpenseCategory = useMemo(() => groupValues(
    items.filter((item) => item.tipo_movimento === "saida" && (hasCashAccess
      ? item.status_pagamento === "pago" && isCashLedgerItem(item)
      : item.natureza === "conta_pagar" && ["pago", "parcial"].includes(item.status_pagamento) && settledAmount(item) > 0)),
    (item) => item.categoria || "Sem categoria",
    (item) => realizedAmount(item, hasCashAccess),
  ), [items, hasCashAccess]);
  const drePeriod = useMemo(() => getDrePeriod({ preset: periodPreset, referenceMonth, customStart, customEnd }), [periodPreset, referenceMonth, customStart, customEnd]);
  const dreItems = useMemo(() => selectDreItems(items, { mode: dreMode, period: drePeriod, includePaidAccounts: !hasCashAccess }), [items, dreMode, drePeriod, hasCashAccess]);
  const dre = useMemo(() => calculateDre(dreItems), [dreItems]);

  return (
    <div className="space-y-6">
      <section className="os-report-panel rounded-2xl border border-border bg-card p-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-next-pink">Central de relatórios</p>
        <div className="mt-2 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div><h2 className="text-xl font-black">Resultado do negócio</h2><p className="mt-1 max-w-3xl text-sm text-muted-foreground">Acompanhe entradas, saídas, lucro e rentabilidade. DRE e patrimônio continuam disponíveis nos relatórios avançados do plano Business.</p></div>
          {hasAdvancedReportsAccess ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => document.getElementById("relatorio-dre")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold hover:border-next-pink/30">DRE</button>
              <button type="button" onClick={() => document.getElementById("relatorio-rentabilidade")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold hover:border-next-pink/30">Rentabilidade</button>
              {hasBalanceAccess ? <button type="button" onClick={() => document.getElementById("relatorio-balanco")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-semibold hover:border-next-cyan/30">Balanço e patrimônio</button> : null}
            </div>
          ) : null}
        </div>
      </section>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))] gap-3">
        <Metric label="Saldo realizado" value={formatCurrencyBRL(totals.saldo)} />
        <Metric label="Entradas realizadas" value={formatCurrencyBRL(totals.entradas)} />
        <Metric label="Saídas realizadas" value={formatCurrencyBRL(totals.saidas)} />
        <Metric label="A receber" value={formatCurrencyBRL(totals.receber)} />
        <Metric label="A pagar" value={formatCurrencyBRL(totals.pagar)} />
      </div>

      {!hasAdvancedReportsAccess ? (
        <section className="rounded-2xl border border-next-purple/25 bg-next-purple/5 p-5">
          <div className="flex items-start gap-3">
            <div className="rounded-xl border border-next-purple/20 bg-next-purple/10 p-2 text-next-purple"><BarChart3 className="h-5 w-5" /></div>
            <div>
              <h3 className="font-black">Relatórios avançados no Business</h3>
              <p className="mt-1 text-sm text-muted-foreground">DRE gerencial, rentabilidade por cliente/projeto/ciclo e balanço patrimonial ficam disponíveis no plano Business.</p>
            </div>
          </div>
        </section>
      ) : null}

      {hasAdvancedReportsAccess ? <section id="relatorio-dre" className="os-report-panel scroll-mt-6 rounded-2xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-next-cyan">DRE gerencial</p>
            <h2 className="mt-1 text-xl font-black">Demonstração do Resultado</h2>
            <p className="mt-1 text-sm text-muted-foreground">Acompanhe receita, custos, despesas, lucro ou prejuízo no período selecionado.</p>
          </div>
          <button type="button" onClick={() => void exportDrePDF({ dre, period: drePeriod, mode: dreMode, itemCount: dreItems.length, company })} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-sm font-semibold hover:bg-foreground/[0.04]">
            <Download className="h-4 w-4" /> Baixar DRE em PDF
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-border bg-secondary/35 p-3 sm:p-4">
          <div className={`os-filter-fields grid gap-3 ${periodPreset === "personalizado" ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3"}`}>
            <Field label="Visão">
              <select value={dreMode} onChange={(event) => setDreMode(event.target.value)} className={inputClass}>
                <option value="realizado">Realizado</option>
                <option value="previsto">Previsto</option>
              </select>
            </Field>
            <Field label="Período">
              <select value={periodPreset} onChange={(event) => setPeriodPreset(event.target.value)} className={inputClass}>
                {DRE_PERIOD_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </Field>
            {periodPreset === "personalizado" ? (
              <>
                <Field label="Data inicial"><input type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} className={inputClass} /></Field>
                <Field label="Data final"><input type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} className={inputClass} /></Field>
              </>
            ) : (
              <Field label="Referência"><input type="month" value={referenceMonth} onChange={(event) => setReferenceMonth(event.target.value)} className={inputClass} /></Field>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border/70 pt-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground"><CalendarRange className="h-3.5 w-3.5 text-next-cyan" /> Período analisado</span>
            <strong className="font-semibold text-foreground">{formatDrePeriod(drePeriod)}</strong>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Metric label="Receita líquida" value={formatCurrencyBRL(dre.receita_liquida)} />
          <Metric label="Lucro bruto" value={formatCurrencyBRL(dre.lucro_bruto)} />
          <Metric label="Lucro / prejuízo" value={formatCurrencyBRL(dre.resultado_final)} />
          <Metric label="Margem líquida" value={`${Number(dre.margem_liquida || 0).toFixed(1)}%`} />
        </div>

        <div className="mt-5 overflow-x-auto rounded-xl border border-border">
          <table className="min-w-full text-sm">
            <tbody>
              <DreLine label="Receita bruta" value={dre.receita_bruta} strong />
              <DreDetails rows={dreBreakdownRows(dre.breakdown.deducao_receita)} sign="-" />
              <DreLine label="(-) Deduções / impostos sobre receita" value={-dre.deducao_receita} />
              <DreLine label="(=) Receita líquida" value={dre.receita_liquida} strong />
              <DreDetails rows={dreBreakdownRows(dre.breakdown.custo_direto)} sign="-" />
              <DreLine label="(-) Custos diretos" value={-dre.custo_direto} />
              <DreLine label="(=) Lucro bruto" value={dre.lucro_bruto} strong />
              <DreDetails rows={dreBreakdownRows(dre.breakdown.despesa_operacional)} sign="-" />
              <DreLine label="(-) Despesas operacionais" value={-dre.despesa_operacional} />
              <DreLine label="(=) Resultado operacional" value={dre.resultado_operacional} strong />
              <DreDetails rows={dreBreakdownRows(dre.breakdown.outra_receita)} sign="+" />
              <DreLine label="(+) Outras receitas" value={dre.outra_receita} />
              <DreDetails rows={dreBreakdownRows(dre.breakdown.outra_despesa)} sign="-" />
              <DreLine label="(-) Outras despesas" value={-dre.outra_despesa} />
              <DreLine label="(=) Lucro / prejuízo do período" value={dre.resultado_final} strong highlight />
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{hasCashAccess ? "No modo Realizado, o DRE usa os movimentos efetivamente registrados no Caixa." : "No modo Realizado, o relatório usa as contas a receber e a pagar que já foram baixadas, sem expor o módulo Caixa."} No modo Previsto, usa contas a receber e a pagar pela data de vencimento. Lançamentos em “Automático” entram como receita bruta quando são entradas e despesa operacional quando são saídas.</p>
      </section> : null}

      {hasAdvancedReportsAccess ? (
        <ProfitabilityReport
          items={items}
          clientes={clientes}
          projetos={projetos}
          ciclos={ciclos}
          hasCashAccess={hasCashAccess}
        />
      ) : null}

      {hasBalanceAccess ? <BalanceSheetReport items={items} patrimonios={patrimonios} hasCashAccess={hasCashAccess} canManageAssets={canManageAssets} onAssetsChanged={onAssetsChanged} /> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportBlock title="Receitas realizadas por origem" rows={byRevenueOrigin} />
        <ReportBlock title="Despesas realizadas por categoria" rows={byExpenseCategory} />
      </div>
    </div>
  );
}

function DreLine({ label, value, strong = false, highlight = false }) {
  return (
    <tr className={`${strong ? "bg-foreground/[0.03] font-bold" : ""} ${highlight ? "border-t-2 border-next-cyan/40" : ""}`}>
      <td className="border-b border-border px-4 py-3">{label}</td>
      <td className={`whitespace-nowrap border-b border-border px-4 py-3 text-right ${Number(value) < 0 ? "text-red-400" : ""}`}>{formatCurrencyBRL(value)}</td>
    </tr>
  );
}

function DreDetails({ rows, sign }) {
  if (!rows.length) return null;
  return rows.map(([label, value]) => (
    <tr key={`${sign}-${label}`}>
      <td className="border-b border-border px-8 py-2 text-xs text-muted-foreground">{label}</td>
      <td className="whitespace-nowrap border-b border-border px-4 py-2 text-right text-xs text-muted-foreground">{sign} {formatCurrencyBRL(Math.abs(value))}</td>
    </tr>
  ));
}

function groupValues(items, keyFn, valueFn = (item) => Number(item.total_previsto || 0)) {
  const map = new Map();
  items.forEach((item) => {
    const key = keyFn(item);
    map.set(key, (map.get(key) || 0) + Number(valueFn(item) || 0));
  });
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function ReportBlock({ title, rows }) {
  return (
    <div className="os-report-panel rounded-2xl border border-border bg-card p-5">
      <h2 className="mb-4 text-sm font-bold">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há movimentos realizados para este relatório.</p> : (
        <div className="space-y-3">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-4 border-b border-border pb-2 last:border-0">
              <span className="text-sm capitalize text-muted-foreground">{String(label).replaceAll("_", " ")}</span>
              <span className="font-semibold">{formatCurrencyBRL(value)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FinancialSettlementModal({ item, empresaId = "", clientes = [], contratos = [], catalogo = [], company = {}, onClose, onChanged }) {
  const isReceivable = item.tipo_movimento !== "saida";
  const total = Math.max(0, Number(item.total_previsto || 0));
  const settled = settledAmount(item);
  const balance = openBalance(item);
  const [amount, setAmount] = useState(balance > 0 ? balance.toFixed(2) : "");
  const [paymentDate, setPaymentDate] = useState(businessDateKey());
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reversingId, setReversingId] = useState("");
  const [receiptBusyId, setReceiptBusyId] = useState("");
  const [hasConfirmedAction, setHasConfirmedAction] = useState(false);
  const native = appParams.nativeSession === true;
  const inFlight = useRef(false);
  const initialScope = useRef(getOperationalAccessScope());
  const [pending, setPending] = useState(null);
  const pendingRef = useRef(null);
  const settlementMounted = useRef(true);
  useEffect(() => {
    settlementMounted.current = true;
    return () => { settlementMounted.current = false; };
  }, []);
  const sameScope = () => settlementMounted.current && initialScope.current === getOperationalAccessScope();
  const remember = value => { pendingRef.current = value; setPending(value); };
  const closeSettlement = () => {
    if (native && (inFlight.current || pendingRef.current && !window.confirm("Operação ainda não confirmada. Confira o histórico antes de registrar uma nova baixa. Fechar?"))) return;
    onClose(hasConfirmedAction);
  };
  const client = clientes.find((record) => record.id === item.cliente_id) || null;
  const contract = contratos.find((record) => record.id === item.contrato_id) || null;
  const product = catalogo.find((record) => record.id === contract?.produto_catalogo_id) || null;
  const settlementDisplay = financialRecordDisplay({ item, client, contract, product });
  const receiptContext = (entry) => ({ account: item, entry, client, contract, product, company, companyName: company?.nome || "Empresa" });

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const rows = await listarBaixasFinanceiras(item.id);
      setHistory(rows);
      return rows;
    } catch (error) {
      toast.error(error?.message || "Não foi possível carregar o histórico de baixas.");
      setHistory([]);
      return [];
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [item.id]);

  useEffect(() => {
    if (balance > 0 && !pendingRef.current) setAmount(balance.toFixed(2));
  }, [balance]);

  const reversedMovementIds = useMemo(() => new Set(
    history
      .filter((entry) => entry.baixa_tipo === "estorno" && entry.baixa_estorno_de_id)
      .map((entry) => String(entry.baixa_estorno_de_id)),
  ), [history]);

  const activeSettlements = useMemo(() => history.filter((entry) => (
    ["parcial", "total"].includes(String(entry.baixa_tipo || ""))
    && !reversedMovementIds.has(String(entry.id || ""))
  )), [history, reversedMovementIds]);

  const parsedAmount = Number(String(amount || "").replace(",", "."));
  const remainingAfter = Number.isFinite(parsedAmount) ? Math.max(0, Number((balance - parsedAmount).toFixed(2))) : balance;
  const canSettle = !["pago", "cancelado"].includes(item.status_pagamento)
    && balance > 0.009
    && Number.isFinite(parsedAmount)
    && parsedAmount > 0
    && parsedAmount <= balance + 0.009
    && Boolean(paymentDate)
    && Boolean(method);
  const isTotalSettlement = canSettle && remainingAfter <= 0.009;

  const submitSettlement = async () => {
    const existing = pendingRef.current;
    if (!canSettle && !(native && existing?.kind === "settle")) return;
    if (native && (!empresaId || inFlight.current || !sameScope() || existing && (existing.kind !== "settle" || existing.empresaId !== empresaId || existing.id !== item.id))) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const intent = existing || { kind: "settle", id: item.id, empresaId,
        total: isTotalSettlement, data: { valor: parsedAmount, dataPagamento: paymentDate,
          metodoPagamento: method, observacao: note, comprovanteUrl: proofUrl,
          baixaId: globalThis.crypto?.randomUUID?.() || `baixa-${Date.now()}` } };
      if (native) remember(intent);
      const baixaId = intent.data.baixaId;
      unwrapCommandResult(await registrarBaixaFinanceira(intent.id, intent.data, native ? { empresaId: intent.empresaId } : {}));
      if (native && !sameScope()) return;
      if (native) remember(null);
      setHasConfirmedAction(true);
      toast.success(intent.total
        ? (isReceivable ? "Recebimento total registrado." : "Pagamento total registrado.")
        : (isReceivable ? "Recebimento parcial registrado." : "Pagamento parcial registrado."));
      setNote("");
      setProofUrl("");
      if (isReceivable) {
        // A baixa ja foi confirmada. Nao aguardar a consulta completa da tela
        // para localizar o movimento persistido e apresentar o recibo.
        const result = await presentConfirmedReceipt({
          baixaId,
          nativeAccountId: native ? item.id : undefined,
          isCurrent: native ? sameScope : undefined,
          loadHistory,
          previewReceipt: (entry) => previewPaymentReceipt(receiptContext(entry)),
          refreshFinancials: onChanged,
          onRefreshError: () => toast.error("Recebimento registrado, mas a listagem nao foi atualizada. Atualize a pagina para conferir os saldos."),
        });
        if (native && !sameScope()) return;
        if (result.opened) toast.success("Recibo gerado para este recebimento.");
        else if (!result.entry) toast.info("Recebimento registrado. O recibo pode ser emitido pelo historico de baixas.");
      } else {
        await onChanged();
        await loadHistory();
      }
      // Manter esta janela aberta para consultar historico, mesmo apos fechar o recibo.
    } catch (error) {
      toast.error(error?.message || "Não foi possível registrar a baixa.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const checkCurrentReceipt = async (entry) => {
    if (!native) return entry;
    if (!sameScope()) return null;
    const rows = await listarBaixasFinanceiras(item.id);
    if (!sameScope()) return null;
    setHistory(rows);
    const confirmed = findNativeReceiptMovement(rows, { accountId: item.id, baixaId: entry.baixa_id, movementId: entry.id });
    if (!confirmed) toast.error("Recibo indisponível: baixa não confirmada, estornada ou histórico incompleto.");
    return confirmed;
  };

  const openReceipt = async (entry) => {
    if (!entry?.id || receiptBusyId) return;
    setReceiptBusyId(`preview:${entry.id}`);
    try {
      const confirmed = await checkCurrentReceipt(entry);
      if (confirmed) await previewPaymentReceipt(receiptContext(confirmed));
    } catch (error) {
      if (!native || sameScope()) toast.error(error?.message || "Não foi possível confirmar o recibo.");
    } finally {
      setReceiptBusyId("");
    }
  };

  const shareReceipt = async (entry, directToClient = false) => {
    if (!entry?.id || receiptBusyId) return;
    setReceiptBusyId(`${directToClient ? "client" : "share"}:${entry.id}`);
    try {
      const confirmed = await checkCurrentReceipt(entry);
      if (confirmed) await sharePaymentReceipt(receiptContext(confirmed), { directToClient });
    } catch (error) {
      if (!native || sameScope()) toast.error(error?.message || "Não foi possível compartilhar o recibo.");
    } finally {
      setReceiptBusyId("");
    }
  };

  const reverseSettlement = async (entry) => {
    if (!entry?.id || reversingId) return;
    const existing = pendingRef.current;
    if (native && (!empresaId || inFlight.current || !sameScope() || existing && (existing.kind !== "reverse" || existing.movementId !== entry.id || existing.empresaId !== empresaId || existing.id !== item.id))) return;
    const actionLabel = isReceivable ? "recebimento" : "pagamento";
    if (!existing && !window.confirm(`Estornar este ${actionLabel} de ${formatCurrencyBRL(entry.total_previsto)}? O caixa receberá a contrapartida e o saldo da conta será reaberto.`)) return;
    const intent = existing || { kind:"reverse", id:item.id, empresaId, movementId:entry.id, date:businessDateKey(),
      commandId:globalThis.crypto?.randomUUID?.() || `estorno-${Date.now()}` };
    if (native) remember(intent);
    inFlight.current = true;
    setReversingId(entry.id);
    try {
      if (native) unwrapCommandResult(await estornarBaixaFinanceira(intent.id, intent.movementId, intent.date, {empresaId:intent.empresaId,nativeCommandId:intent.commandId}));
      else await estornarBaixaFinanceira(item.id, entry.id, intent.date);
      if (native && !sameScope()) return;
      if (native) remember(null);
      setHasConfirmedAction(true);
      toast.success("Baixa estornada e saldo recalculado.");
      await onChanged();
      await loadHistory();
    } catch (error) {
      toast.error(error?.message || "Não foi possível estornar esta baixa.");
    } finally {
      inFlight.current = false;
      setReversingId("");
    }
  };

  const reverseLegacy = async () => {
    if (reversingId || native) return;
    if (!window.confirm(`Estornar a baixa total de ${formatCurrencyBRL(total)}? O sistema preservará o histórico e reabrirá a conta.`)) return;
    setReversingId("legacy");
    try {
      await estornarRegistroFinanceiro(item, businessDateKey());
      setHasConfirmedAction(true);
      toast.success("Baixa estornada e conta reaberta.");
      await onChanged();
      await loadHistory();
    } catch (error) {
      toast.error(error?.message || "Não foi possível estornar a baixa.");
    } finally {
      setReversingId("");
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-[110] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm sm:p-5" onClick={closeSettlement}>
      <div className="os-modal-panel max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl overflow-y-auto rounded-3xl border border-border bg-card p-5 shadow-2xl sm:p-6" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-next-cyan">{isReceivable ? "Contas a receber" : "Contas a pagar"}</p>
            <h2 className="mt-1 text-xl font-black">{isReceivable ? "Registrar recebimento" : "Registrar pagamento"}</h2>
            <p className="mt-1 text-sm font-semibold text-foreground">{settlementDisplay.title || "Conta financeira"}</p>
            {settlementDisplay.detail ? <p className="mt-0.5 text-xs text-muted-foreground">{settlementDisplay.detail}</p> : null}
            {settlementDisplay.contractCode ? <p className="mt-0.5 text-[11px] text-muted-foreground">Contrato {settlementDisplay.contractCode}</p> : null}
          </div>
          <button type="button" onClick={closeSettlement} className="rounded-xl border border-border p-2 text-muted-foreground hover:text-foreground" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-border bg-secondary/35 p-3">
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Valor original</p>
            <p className="mt-1 text-sm font-black">{formatCurrencyBRL(total)}</p>
          </div>
          <div className="rounded-xl border border-border bg-secondary/35 p-3">
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Já baixado</p>
            <p className="mt-1 text-sm font-black text-green-400">{formatCurrencyBRL(settled)}</p>
          </div>
          <div className="rounded-xl border border-next-cyan/20 bg-next-cyan/[0.05] p-3">
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Saldo aberto</p>
            <p className="mt-1 text-sm font-black text-next-cyan">{formatCurrencyBRL(balance)}</p>
          </div>
        </div>

        {pending && native ? <div role="status" className="mt-4 rounded-lg border border-amber-500/30 p-3 text-xs">Operação pendente de confirmação. Preserve a referência e retome a mesma solicitação. <span className="break-all">{pending.kind === "settle" ? pending.data.baixaId : pending.commandId}</span>{pending.kind === "reverse" ? <button type="button" disabled={Boolean(reversingId)} onClick={() => void reverseSettlement({id:pending.movementId})} className="block mt-2 font-bold">Retomar mesmo estorno</button> : null}</div> : null}
        {(!["pago", "cancelado"].includes(item.status_pagamento) && balance > 0.009 || native && pending?.kind === "settle") ? (
          <section className="mt-5 rounded-2xl border border-border bg-background/35 p-4">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black">Nova baixa</h3>
                <p className="text-xs text-muted-foreground">Pode ser parcial ou quitar todo o saldo.</p>
              </div>
              <button type="button" onClick={() => setAmount(balance.toFixed(2))} disabled={native && Boolean(pending)} className="rounded-lg border border-next-cyan/20 bg-next-cyan/10 px-2.5 py-1.5 text-[11px] font-bold text-next-cyan">
                Usar saldo total
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={isReceivable ? "Valor recebido *" : "Valor pago *"}>
                <input
                  type="number"
                  min="0.01"
                  max={balance}
                  step="0.01"
                  value={amount}
                  disabled={native && Boolean(pending)}
                  onChange={(event) => setAmount(event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Data da baixa *">
                <input type="date" disabled={native && Boolean(pending)} value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} className={inputClass} />
              </Field>
              <Field label="Forma de pagamento *">
                <select disabled={native && Boolean(pending)} value={method} onChange={(event) => setMethod(event.target.value)} className={inputClass}>
                  <option value="">Selecione</option>
                  <option value="pix">PIX</option>
                  <option value="boleto">Boleto</option>
                  <option value="cartao">Cartão</option>
                  <option value="dinheiro">Dinheiro</option>
                  <option value="transferencia">Transferência</option>
                  <option value="outro">Outro</option>
                </select>
              </Field>
              <Field label="Comprovante (URL)">
                <input disabled={native && Boolean(pending)} value={proofUrl} onChange={(event) => setProofUrl(event.target.value)} placeholder="https://..." className={inputClass} />
              </Field>
            </div>

            <div className="mt-3">
              <Field label="Observação">
                <textarea rows={2} disabled={native && Boolean(pending)} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Opcional" className={`${inputClass} resize-none`} />
              </Field>
            </div>

            <div className={`mt-4 rounded-xl border p-3 text-xs ${isTotalSettlement ? "border-green-500/20 bg-green-500/[0.06] text-green-300" : "border-next-cyan/20 bg-next-cyan/[0.05] text-next-cyan"}`}>
              {Number.isFinite(parsedAmount) && parsedAmount > balance + 0.009
                ? `O valor ultrapassa o saldo aberto de ${formatCurrencyBRL(balance)}.`
                : isTotalSettlement
                  ? "Esta baixa quitará a conta integralmente."
                  : `Após esta baixa, permanecerá ${formatCurrencyBRL(remainingAfter)} em aberto.`}
            </div>

            <button
              type="button"
              onClick={() => void submitSettlement()}
              disabled={saving || (!canSettle && !(native && pending?.kind === "settle")) || (native && pending?.kind === "reverse")}
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-green-500 px-4 text-sm font-black text-white disabled:opacity-40"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving ? "Registrando..." : native && pending?.kind === "settle" ? "Retomar mesma baixa" : isTotalSettlement ? "Registrar quitação" : (isReceivable ? "Registrar recebimento parcial" : "Registrar pagamento parcial")}
            </button>
          </section>
        ) : null}

        <section className="mt-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-black">Histórico de baixas</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">Cada movimento é preservado individualmente no Caixa.</p>
            </div>
            <span className="shrink-0 rounded-full border border-border bg-secondary px-2.5 py-1 text-[10px] font-bold text-muted-foreground">{activeSettlements.length} ativa(s)</span>
          </div>

          <div className="mt-3 space-y-2">
            {loadingHistory ? (
              <div className="rounded-xl border border-border bg-secondary/25 p-4 text-center text-xs text-muted-foreground">Carregando histórico...</div>
            ) : history.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                {item.status_pagamento === "pago" ? native ? "Baixa antiga sem detalhamento individual. Concilie o histórico antes de estornar." : "Baixa antiga sem detalhamento individual. Você ainda pode estornar a quitação total." : "Nenhuma baixa registrada ainda."}
                {item.status_pagamento === "pago" && !native ? (
                  <button type="button" onClick={() => void reverseLegacy()} disabled={Boolean(reversingId)} className="mx-auto mt-3 block rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 font-bold text-amber-400 disabled:opacity-40">
                    {reversingId === "legacy" ? "Estornando..." : "Estornar baixa total"}
                  </button>
                ) : null}
              </div>
            ) : history.map((entry) => {
              const isReversal = entry.baixa_tipo === "estorno";
              const reversed = !isReversal && reversedMovementIds.has(String(entry.id || ""));
              return (
                <div key={entry.id} className={`rounded-xl border p-3 ${isReversal || reversed ? "border-border bg-secondary/25 opacity-70" : "border-border bg-background/40"}`}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-black">{formatCurrencyBRL(entry.total_previsto)}</p>
                        <span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${isReversal ? "border-amber-500/20 text-amber-400" : reversed ? "border-border text-muted-foreground" : "border-green-500/20 text-green-400"}`}>
                          {isReversal ? "Estorno" : reversed ? "Estornada" : entry.baixa_tipo === "total" ? "Quitação" : "Parcial"}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {formatDateBR(entry.data_pagamento)}{entry.metodo_pagamento ? ` · ${entry.metodo_pagamento.replaceAll("_", " ")}` : ""}
                      </p>
                      {entry.observacoes ? <p className="mt-1 break-words text-[11px] leading-relaxed text-muted-foreground">{entry.observacoes}</p> : null}
                      {entry.comprovante_url ? <button type="button" onClick={async () => {
                        try {
                          const url = await financeiroService.resolveProofUrl(entry.id);
                          if (!url) throw new Error("Comprovante indisponível.");
                          window.open(url, "_blank", "noopener,noreferrer");
                        } catch (error) {
                          toast.error(error?.message || "Não foi possível abrir o comprovante.");
                        }
                      }} className="mt-2 inline-block text-[11px] font-bold text-next-cyan">Abrir comprovante</button> : null}
                    </div>
                    {!isReversal && !reversed ? (
                      <div className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:shrink-0 sm:flex-wrap sm:justify-end">
                        {isReceivable ? <>
                          <button type="button" onClick={() => void openReceipt(entry)} disabled={Boolean(receiptBusyId)} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-border bg-secondary/60 px-2.5 py-1.5 text-[10px] font-bold text-foreground disabled:opacity-40">
                            <ReceiptText className="h-3 w-3" /> {receiptBusyId === `preview:${entry.id}` ? "Gerando..." : "Recibo"}
                          </button>
                          <button type="button" onClick={() => void shareReceipt(entry, false)} disabled={Boolean(receiptBusyId)} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-next-cyan/20 bg-next-cyan/10 px-2.5 py-1.5 text-[10px] font-bold text-next-cyan disabled:opacity-40">
                            <Share2 className="h-3 w-3" /> {receiptBusyId === `share:${entry.id}` ? "Abrindo..." : "Compartilhar"}
                          </button>
                          {client?.telefone_whatsapp ? <button type="button" onClick={() => void shareReceipt(entry, true)} disabled={Boolean(receiptBusyId)} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-green-500/20 bg-green-500/10 px-2.5 py-1.5 text-[10px] font-bold text-green-400 disabled:opacity-40">
                            <MessageCircle className="h-3 w-3" /> {receiptBusyId === `client:${entry.id}` ? "Abrindo..." : "WhatsApp cliente"}
                          </button> : null}
                        </> : null}
                        <button type="button" onClick={() => void reverseSettlement(entry)} disabled={saving || Boolean(reversingId) || Boolean(receiptBusyId) || (native && Boolean(pending))} className="inline-flex min-h-9 items-center justify-center rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-bold text-amber-400 disabled:opacity-40">
                          {reversingId === entry.id ? "Estornando..." : "Estornar"}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

function FinanceiroModal({ item, initial, view, clientes, contratos, projetos, isAdmin, onClose, onSave }) {
  const [form, setForm] = useState(item || initial || initialForView(view));
  const [saving, setSaving] = useState(false);
  const movimento = form.tipo_movimento || (view === "pagar" ? "saida" : "entrada");
  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const isCash = view === "caixa" && !form.id;
  const isAccountView = ["receber", "pagar"].includes(view);
  const isClosedAccount = isAccountView && Boolean(form.id) && ["pago", "cancelado"].includes(String(form.status_pagamento || ""));
  const hasSettlements = isAccountView && Boolean(form.id) && (String(form.status_pagamento || "") === "parcial" || settledAmount(form) > 0.009);
  const isGeneratedAccount = isAccountView && Boolean(form.id) && String(form.origem_lancamento || "manual") !== "manual";
  const isImmutableCashRecord = view === "caixa" && Boolean(form.id) && ["entrada_avulsa", "saida_avulsa"].includes(String(form.natureza || ""));
  const canEditCoreAccount = isAccountView && (!form.id || (!isClosedAccount && !isGeneratedAccount && !hasSettlements));
  const canEditDueDate = isAccountView && (!form.id || (isAdmin && !isClosedAccount));
  const originLabel = {
    manual: "Manual",
    contrato: "Contrato",
    projeto: "Projeto",
    servico_avulso: "One-Demand",
    ciclo: "Ciclo",
  }[String(form.origem_lancamento || "manual")] || "Sistema";
  const selectedClient = clientes.find((item) => item.id === form.cliente_id);
  const selectedContract = contratos.find((item) => item.id === form.contrato_id);
  const selectedProject = projetos.find((item) => item.id === form.projeto_id);

  const handleSave = async () => {
    setSaving(true);
    try {
      let result;
      if (isAccountView) {
        const payload = {
          registro_financeiro: form.registro_financeiro || "",
          total_previsto: Number(form.total_previsto || 0),
          data_vencimento: form.data_vencimento || "",
          categoria: form.categoria || "",
          dre_classificacao: form.dre_classificacao || "automatico",
          cliente_id: form.cliente_id || "",
          favorecido: form.favorecido || "",
          contrato_id: form.contrato_id || "",
          projeto_id: form.projeto_id || "",
          observacoes: form.observacoes || "",
        };
        if (form.id && !isAdmin) delete payload.data_vencimento;
        result = form.id
          ? unwrapCommandResult(await atualizarDetalhesRegistroFinanceiro(form.id, payload))
          : unwrapCommandResult(await criarContaManualFinanceira(view, payload));
      } else {
        const payload = {
          ...form,
          tipo_movimento: movimento,
          natureza: isCash
            ? (movimento === "entrada" ? "entrada_avulsa" : "saida_avulsa")
            : form.natureza || (movimento === "entrada" ? "conta_receber" : "conta_pagar"),
          origem_lancamento: form.origem_lancamento || "manual",
          status_pagamento: isCash ? "pago" : (form.status_pagamento || "pendente"),
          data_pagamento: isCash ? (form.data_pagamento || businessDateKey()) : form.data_pagamento,
          total_previsto: Number(form.total_previsto || 0),
          valor_mensal: Number(form.valor_mensal || 0),
          verba_anuncio: Number(form.verba_anuncio || 0),
        };
        delete payload.id;
        result = form.id
          ? unwrapCommandResult(await atualizarRegistroFinanceiro(form.id, payload))
          : unwrapCommandResult(await criarRegistroFinanceiro(payload));
      }
      if (result?.id) result = await syncFinancialRecord(result.id);
      await onSave();
      onClose();
    } finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!form.id || !window.confirm("Arquivar este lançamento financeiro?")) return;
    unwrapCommandResult(await arquivarRegistroFinanceiro(form.id));
    await onSave();
    onClose();
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="os-modal-panel max-h-[calc(100dvh-2rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(event) => event.stopPropagation()}>
        <div className="os-modal-header mb-5 flex items-center justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-black">{isImmutableCashRecord ? "Detalhes do lançamento" : form.id ? (isAccountView ? "Detalhes da conta" : "Editar lançamento") : view === "caixa" ? "Novo movimento de caixa" : view === "pagar" ? "Nova conta a pagar" : "Nova conta a receber"}</h2>
              {isAccountView && form.id ? <span className="rounded-full border border-border bg-secondary px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{originLabel}</span> : null}
            </div>
            <p className="text-xs text-muted-foreground">
              {isImmutableCashRecord
                ? "Registro imutável do Caixa. Correções devem ser feitas por estorno na conta de origem."
                : isClosedAccount
                  ? "Conta encerrada. Dados financeiros ficam protegidos; use Estornar ou Reabrir para corrigir o fluxo."
                  : hasSettlements
                    ? "Conta com baixa parcial. Valor, descrição e vínculos ficam protegidos; use o histórico de baixas para ajustes financeiros."
                    : isGeneratedAccount
                      ? "Conta gerada pelo sistema. Vínculos, valor e descrição ficam protegidos para preservar a origem."
                      : isAccountView
                      ? "Edite apenas os dados necessários da conta. Status e origem são controlados pelo sistema."
                      : "Lançamento financeiro."}
            </p>
          </div>
          <button onClick={onClose}><X className="h-5 w-5" /></button>
        </div>

        {isAccountView ? (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Field label="Descrição / registro *">
                <input
                  value={form.registro_financeiro || ""}
                  onChange={(e) => set("registro_financeiro", e.target.value)}
                  readOnly={!canEditCoreAccount}
                  className={`${inputClass} ${!canEditCoreAccount ? "cursor-default opacity-70" : ""}`}
                />
              </Field>
              <Field label="Valor (R$) *">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.total_previsto ?? ""}
                  onChange={(e) => set("total_previsto", e.target.value)}
                  readOnly={!canEditCoreAccount}
                  className={`${inputClass} ${!canEditCoreAccount ? "cursor-default opacity-70" : ""}`}
                />
              </Field>
              <Field label="Data de vencimento">
                <input
                  type="date"
                  value={form.data_vencimento || ""}
                  onChange={(e) => set("data_vencimento", e.target.value)}
                  disabled={!canEditDueDate}
                  className={`${inputClass} ${!canEditDueDate ? "cursor-default opacity-70" : ""}`}
                />
              </Field>
              {view === "pagar" ? (
                <Field label="Fornecedor / favorecido">
                  <input
                    value={form.favorecido || ""}
                    onChange={(e) => set("favorecido", e.target.value)}
                    readOnly={!canEditCoreAccount}
                    placeholder="Quem receberá o pagamento"
                    className={`${inputClass} ${!canEditCoreAccount ? "cursor-default opacity-70" : ""}`}
                  />
                </Field>
              ) : (
                <Field label="Cliente">
                  <select
                    value={form.cliente_id || ""}
                    onChange={(e) => set("cliente_id", e.target.value)}
                    disabled={!canEditCoreAccount}
                    className={`${inputClass} ${!canEditCoreAccount ? "cursor-default opacity-70" : ""}`}
                  >
                    <option value="">Sem cliente</option>
                    {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Categoria">
                <input
                  value={form.categoria || ""}
                  onChange={(e) => set("categoria", e.target.value)}
                  placeholder={view === "pagar" ? "Ex.: equipe, ferramenta, imposto" : "Ex.: mensalidade, projeto, One-Demand"}
                  className={inputClass}
                />
              </Field>
              <Field label="Classificação DRE">
                <select value={form.dre_classificacao || "automatico"} onChange={(e) => set("dre_classificacao", e.target.value)} className={inputClass}>
                  {DRE_CLASS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </Field>
              {view === "pagar" ? (
                <Field label="Cliente relacionado (opcional)">
                  <select
                    value={form.cliente_id || ""}
                    onChange={(e) => set("cliente_id", e.target.value)}
                    disabled={!canEditCoreAccount}
                    className={`${inputClass} ${!canEditCoreAccount ? "cursor-default opacity-70" : ""}`}
                  >
                    <option value="">Sem cliente relacionado</option>
                    {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </select>
                </Field>
              ) : null}
              {canEditCoreAccount ? (
                <>
                  <Field label="Contrato (opcional)">
                    <select value={form.contrato_id || ""} onChange={(e) => set("contrato_id", e.target.value)} className={inputClass}>
                      <option value="">Sem contrato</option>
                      {contratos.map((c) => <option key={c.id} value={c.id}>{c.nome_contrato}</option>)}
                    </select>
                  </Field>
                  <Field label="Projeto (opcional)">
                    <select value={form.projeto_id || ""} onChange={(e) => set("projeto_id", e.target.value)} className={inputClass}>
                      <option value="">Sem projeto</option>
                      {projetos.map((p) => <option key={p.id} value={p.id}>{p.nome_projeto}</option>)}
                    </select>
                  </Field>
                </>
              ) : null}
            </div>

            {(isGeneratedAccount || isClosedAccount || hasSettlements) && (selectedClient || selectedContract || selectedProject) ? (
              <div className="mt-4 rounded-xl border border-border bg-secondary/35 p-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Vínculos protegidos</p>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  {selectedClient ? <span className="rounded-lg border border-border bg-background/50 px-2.5 py-1.5">Cliente: <strong>{selectedClient.nome}</strong></span> : null}
                  {selectedContract ? <span className="rounded-lg border border-border bg-background/50 px-2.5 py-1.5">Contrato: <strong>{selectedContract.nome_contrato}</strong></span> : null}
                  {selectedProject ? <span className="rounded-lg border border-border bg-background/50 px-2.5 py-1.5">Projeto: <strong>{selectedProject.nome_projeto}</strong></span> : null}
                </div>
              </div>
            ) : null}

            {form.id && !isClosedAccount && !isAdmin ? (
              <p className="mt-2 text-xs text-muted-foreground">A data de vencimento de uma conta existente só pode ser alterada por um administrador.</p>
            ) : null}
          </>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {view === "caixa" && !form.id ? (
              <Field label="Movimento *">
                <select value={movimento} onChange={(e) => setForm((current) => ({ ...current, tipo_movimento: e.target.value }))} className={inputClass}>
                  <option value="entrada">Entrada</option>
                  <option value="saida">Saída</option>
                </select>
              </Field>
            ) : null}
            <Field label="Descrição / registro *"><input value={form.registro_financeiro || ""} onChange={(e) => set("registro_financeiro", e.target.value)} readOnly={isImmutableCashRecord} className={`${inputClass} ${isImmutableCashRecord ? "cursor-default opacity-80" : ""}`} /></Field>
            <Field label="Valor (R$) *"><input type="number" step="0.01" value={form.total_previsto ?? ""} onChange={(e) => set("total_previsto", e.target.value)} readOnly={isImmutableCashRecord} className={`${inputClass} ${isImmutableCashRecord ? "cursor-default opacity-80" : ""}`} /></Field>
            <Field label="Data do movimento">
              <input type="date" value={form.data_pagamento || ""} onChange={(e) => set("data_pagamento", e.target.value)} disabled={isImmutableCashRecord} className={`${inputClass} ${isImmutableCashRecord ? "cursor-default opacity-80" : ""}`} />
            </Field>
            <Field label="Categoria"><input value={form.categoria || ""} onChange={(e) => set("categoria", e.target.value)} readOnly={isImmutableCashRecord} className={`${inputClass} ${isImmutableCashRecord ? "cursor-default opacity-80" : ""}`} /></Field>
            <Field label="Classificação DRE">
              <select value={form.dre_classificacao || "automatico"} onChange={(e) => set("dre_classificacao", e.target.value)} disabled={isImmutableCashRecord} className={`${inputClass} ${isImmutableCashRecord ? "cursor-default opacity-80" : ""}`}>
                {DRE_CLASS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </Field>
          </div>
        )}

        <div className="mt-3">
          <Field label="Observações">
            <textarea rows={3} value={form.observacoes || ""} onChange={(e) => set("observacoes", e.target.value)} readOnly={isImmutableCashRecord} className={`${inputClass} resize-none ${isImmutableCashRecord ? "cursor-default opacity-80" : ""}`} />
          </Field>
        </div>
        <div className="os-modal-footer mt-6 flex items-center justify-between gap-3">
          <div>{form.id && !isAccountView && !isImmutableCashRecord ? <button onClick={handleDelete} className="text-sm text-red-400">Arquivar lançamento</button> : null}</div>
          <div className="flex gap-3">
            <button onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-muted-foreground">{isImmutableCashRecord ? "Fechar" : "Cancelar"}</button>
            {!isImmutableCashRecord ? (
              <button
                onClick={handleSave}
                disabled={saving || (!form.id && (!form.registro_financeiro || Number(form.total_previsto || 0) <= 0))}
                className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saving ? "Salvando..." : form.id ? "Salvar ajustes" : "Salvar"}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value, onClick, active = false }) {
  const className = `os-finance-metric min-w-0 rounded-2xl border bg-card p-3 text-left transition sm:p-4 ${active ? "border-next-cyan/35 ring-1 ring-next-cyan/10" : "border-border"} ${onClick ? "cursor-pointer hover:border-next-cyan/25 hover:bg-foreground/[0.02]" : ""}`;
  const content = <><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 break-words text-lg font-black sm:text-xl">{value}</p></>;
  return onClick ? <button type="button" aria-pressed={active} onClick={onClick} className={className}>{content}</button> : <div className={className}>{content}</div>;
}

function Loading() {
  return <div className="flex h-48 items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" /></div>;
}

function Field({ label, children }) {
  return <label className="block"><span className="os-field-label mb-1 block text-xs font-semibold text-foreground">{label}</span>{children}</label>;
}

const inputClass = "os-form-control w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none";
