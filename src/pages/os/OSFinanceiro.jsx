// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { authorizedDataService } from "@/services/access/access.service";
import { arquivarRegistroFinanceiro, atualizarRegistroFinanceiro, criarRegistroFinanceiro, marcarRegistroFinanceiroComoPago } from "@/commands/financeiro/financeiro.commands";
import { formatCurrencyBRL, syncFinancialRecord } from "@/lib/nextos";
import { unwrapCommandResult } from "@/services/core/command-result";
import { useAuth } from "@/lib/AuthContext";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Plus, RefreshCw, X } from "lucide-react";

const STATUS_C = {
  pendente: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  pago: "bg-green-500/10 text-green-400 border-green-500/20",
  atrasado: "bg-red-500/10 text-red-400 border-red-500/20",
  cancelado: "bg-muted text-muted-foreground border-border",
};

const TABS = [
  ["todos", "Todos"],
  ["conta_receber", "Contas a receber"],
  ["conta_pagar", "Contas a pagar"],
  ["entrada", "Entradas"],
  ["saida", "Saídas"],
];

function normalizeDate(date) {
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function daysUntilDue(date) {
  const due = normalizeDate(date);
  if (!due) return 999999;
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((due.getTime() - start.getTime()) / 86400000);
}

function normalizeFinancial(item) {
  const contractLinked = Boolean(item.contrato_id);
  return {
    ...item,
    tipo_movimento: item.tipo_movimento || "entrada",
    natureza: item.natureza || (contractLinked ? "conta_receber" : "entrada_avulsa"),
    origem_lancamento: item.origem_lancamento || (contractLinked ? "contrato" : "manual"),
  };
}

function sortFinancialItems(list) {
  return [...list].map(normalizeFinancial).sort((a, b) => {
    const aDone = ["pago", "cancelado"].includes(a.status_pagamento);
    const bDone = ["pago", "cancelado"].includes(b.status_pagamento);
    if (aDone !== bDone) return aDone ? 1 : -1;
    return daysUntilDue(a.data_vencimento) - daysUntilDue(b.data_vencimento);
  });
}

export default function OSFinanceiro() {
  const { canPerform } = useAuth();
  const [items, setItems] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [contratos, setContratos] = useState([]);
  const [projetos, setProjetos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [tab, setTab] = useState("todos");
  const [statusFilter, setStatusFilter] = useState("todos");
  const [syncingId, setSyncingId] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const data = await authorizedDataService.listResources(["Financeiro", "Cliente", "Contrato", "Projeto"]);
      setItems(sortFinancialItems((data.Financeiro || []).filter((item) => item.arquivado !== true)));
      setClientes((data.Cliente || []).filter((item) => item.arquivado !== true));
      setContratos((data.Contrato || []).filter((item) => item.arquivado !== true));
      setProjetos((data.Projeto || []).filter((item) => item.arquivado !== true));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const totals = useMemo(() => {
    const paid = items.filter((item) => item.status_pagamento === "pago");
    const entradas = paid.filter((item) => item.tipo_movimento === "entrada").reduce((sum, item) => sum + Number(item.total_previsto || 0), 0);
    const saidas = paid.filter((item) => item.tipo_movimento === "saida").reduce((sum, item) => sum + Number(item.total_previsto || 0), 0);
    const receber = items.filter((item) => item.natureza === "conta_receber" && !["pago", "cancelado"].includes(item.status_pagamento)).reduce((sum, item) => sum + Number(item.total_previsto || 0), 0);
    const pagar = items.filter((item) => item.natureza === "conta_pagar" && !["pago", "cancelado"].includes(item.status_pagamento)).reduce((sum, item) => sum + Number(item.total_previsto || 0), 0);
    return { entradas, saidas, saldo: entradas - saidas, receber, pagar };
  }, [items]);

  const filtered = useMemo(() => items.filter((item) => {
    if (tab === "conta_receber" && item.natureza !== "conta_receber") return false;
    if (tab === "conta_pagar" && item.natureza !== "conta_pagar") return false;
    if (tab === "entrada" && item.tipo_movimento !== "entrada") return false;
    if (tab === "saida" && item.tipo_movimento !== "saida") return false;
    if (statusFilter === "vencidos") return !["pago", "cancelado"].includes(item.status_pagamento) && daysUntilDue(item.data_vencimento) < 0;
    if (statusFilter !== "todos" && item.status_pagamento !== statusFilter) return false;
    return true;
  }), [items, tab, statusFilter]);

  const handleSync = async (id) => {
    setSyncingId(id);
    try { await syncFinancialRecord(id); await load(); }
    finally { setSyncingId(""); }
  };

  const handleMarkPaid = async (event, item) => {
    event.stopPropagation();
    const action = item.tipo_movimento === "saida" ? "pagamento" : "recebimento";
    if (!window.confirm(`Confirmar ${action} de ${formatCurrencyBRL(item.total_previsto)}?`)) return;
    unwrapCommandResult(await marcarRegistroFinanceiroComoPago(item.id, new Date().toISOString().slice(0, 10)));
    await load();
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black sm:text-3xl">Financeiro</h1>
          <p className="text-sm text-muted-foreground">Entradas, saídas, contas a pagar e contas a receber · contratos, projetos e lançamentos manuais</p>
        </div>
        {canPerform("create", "Financeiro") ? (
          <button onClick={() => setModal({ tipo_movimento: "entrada", natureza: "conta_receber", origem_lancamento: "manual", status_pagamento: "pendente", saude_financeira: "em_dia", total_previsto: 0 })} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">
            <Plus className="h-4 w-4" /> Novo lançamento
          </button>
        ) : null}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Metric label="Saldo realizado" value={formatCurrencyBRL(totals.saldo)} />
        <Metric label="Entradas realizadas" value={formatCurrencyBRL(totals.entradas)} />
        <Metric label="Saídas realizadas" value={formatCurrencyBRL(totals.saidas)} />
        <Metric label="A receber" value={formatCurrencyBRL(totals.receber)} />
        <Metric label="A pagar" value={formatCurrencyBRL(totals.pagar)} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {TABS.map(([value, label]) => <button key={value} onClick={() => setTab(value)} className={`rounded-xl border px-3 py-2 text-xs font-semibold ${tab === value ? "border-next-pink bg-next-pink/10 text-next-pink" : "border-border text-muted-foreground"}`}>{label}</button>)}
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="ml-auto rounded-xl border border-border bg-card px-3 py-2 text-sm">
          <option value="todos">Todos os status</option><option value="vencidos">Vencidos</option><option value="pendente">Pendente</option><option value="pago">Pago</option><option value="cancelado">Cancelado</option>
        </select>
      </div>

      {loading ? <div className="flex h-48 items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" /></div> : filtered.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">Nenhum lançamento encontrado.</div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="overflow-x-auto"><table className="w-full min-w-[760px]">
            <thead><tr className="border-b border-border text-left text-[10px] uppercase tracking-widest text-muted-foreground"><th className="px-4 py-3">Movimento</th><th className="px-4 py-3">Lançamento</th><th className="px-4 py-3">Origem</th><th className="px-4 py-3">Valor</th><th className="px-4 py-3">Vencimento</th><th className="px-4 py-3">Status</th><th className="px-4 py-3" /></tr></thead>
            <tbody>{filtered.map((item) => {
              const entrada = item.tipo_movimento === "entrada";
              const projeto = projetos.find((p) => p.id === item.projeto_id);
              const contrato = contratos.find((c) => c.id === item.contrato_id);
              return <tr key={item.id} onClick={() => setModal(item)} className="cursor-pointer border-b border-border last:border-0 hover:bg-foreground/[0.02]">
                <td className="px-4 py-3"><span className={`inline-flex items-center gap-1 text-xs font-semibold ${entrada ? "text-green-400" : "text-red-400"}`}>{entrada ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}{entrada ? "Entrada" : "Saída"}</span><p className="mt-1 text-[10px] text-muted-foreground">{item.natureza?.replaceAll("_", " ")}</p></td>
                <td className="px-4 py-3"><p className="text-sm font-medium">{item.registro_financeiro}</p><p className="text-xs text-muted-foreground">{item.favorecido || clientes.find((c) => c.id === item.cliente_id)?.nome || "—"}</p></td>
                <td className="px-4 py-3 text-xs text-muted-foreground"><p>{item.origem_lancamento?.replaceAll("_", " ")}</p><p>{projeto?.nome_projeto || contrato?.nome_contrato || item.categoria || "—"}</p></td>
                <td className="px-4 py-3 font-semibold">{formatCurrencyBRL(item.total_previsto)}</td>
                <td className="px-4 py-3 text-sm text-muted-foreground">{item.data_vencimento || "—"}</td>
                <td className="px-4 py-3"><span className={`rounded-full border px-2 py-1 text-xs ${STATUS_C[item.status_pagamento] || "border-border"}`}>{item.status_pagamento || "pendente"}</span></td>
                <td className="px-4 py-3"><div className="flex gap-2">{item.status_pagamento !== "pago" ? <button onClick={(event) => void handleMarkPaid(event, item)} className="text-green-400" title={entrada ? "Confirmar recebimento" : "Confirmar pagamento"}><CheckCircle2 className="h-4 w-4" /></button> : null}<button onClick={(event) => { event.stopPropagation(); void handleSync(item.id); }} disabled={syncingId === item.id} className="text-next-cyan"><RefreshCw className={`h-4 w-4 ${syncingId === item.id ? "animate-spin" : ""}`} /></button></div></td>
              </tr>;
            })}</tbody>
          </table></div>
        </div>
      )}

      {modal ? <FinanceiroModal item={modal.id ? modal : null} initial={modal} clientes={clientes} contratos={contratos} projetos={projetos} onClose={() => setModal(null)} onSave={load} /> : null}
    </div>
  );
}

function FinanceiroModal({ item, initial, clientes, contratos, projetos, onClose, onSave }) {
  const [form, setForm] = useState(item || initial || {});
  const [saving, setSaving] = useState(false);
  const movimento = form.tipo_movimento || "entrada";
  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        ...form,
        tipo_movimento: movimento,
        natureza: form.natureza || (movimento === "entrada" ? "entrada_avulsa" : "saida_avulsa"),
        origem_lancamento: form.origem_lancamento || "manual",
        total_previsto: Number(form.total_previsto || 0),
        valor_mensal: Number(form.valor_mensal || 0),
        verba_anuncio: Number(form.verba_anuncio || 0),
      };
      delete payload.id;
      let result = form.id ? unwrapCommandResult(await atualizarRegistroFinanceiro(form.id, payload)) : unwrapCommandResult(await criarRegistroFinanceiro(payload));
      if (result?.id) result = await syncFinancialRecord(result.id);
      await onSave();
      onClose();
    } finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!form.id || !window.confirm("Arquivar este lançamento financeiro?")) return;
    unwrapCommandResult(await arquivarRegistroFinanceiro(form.id));
    await onSave(); onClose();
  };

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}><div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(event) => event.stopPropagation()}>
    <div className="mb-5 flex items-center justify-between"><div><h2 className="text-xl font-black">{form.id ? "Editar lançamento" : "Novo lançamento"}</h2><p className="text-xs text-muted-foreground">Pode nascer de contrato/projeto ou ser inserido manualmente.</p></div><button onClick={onClose}><X className="h-5 w-5" /></button></div>
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <Field label="Movimento *"><select value={movimento} onChange={(e) => { const value = e.target.value; setForm((c) => ({ ...c, tipo_movimento: value, natureza: value === "entrada" ? "conta_receber" : "conta_pagar" })); }} className={inputClass}><option value="entrada">Entrada</option><option value="saida">Saída</option></select></Field>
      <Field label="Natureza *"><select value={form.natureza || (movimento === "entrada" ? "conta_receber" : "conta_pagar")} onChange={(e) => set("natureza", e.target.value)} className={inputClass}>{movimento === "entrada" ? <><option value="conta_receber">Conta a receber</option><option value="entrada_avulsa">Entrada avulsa</option></> : <><option value="conta_pagar">Conta a pagar</option><option value="saida_avulsa">Saída avulsa</option></>}</select></Field>
      <Field label="Descrição / registro *"><input value={form.registro_financeiro || ""} onChange={(e) => set("registro_financeiro", e.target.value)} className={inputClass} /></Field>
      <Field label="Valor (R$) *"><input type="number" step="0.01" value={form.total_previsto ?? ""} onChange={(e) => set("total_previsto", e.target.value)} className={inputClass} /></Field>
      <Field label="Origem"><select value={form.origem_lancamento || "manual"} onChange={(e) => set("origem_lancamento", e.target.value)} className={inputClass}><option value="manual">Manual</option><option value="contrato">Contrato</option><option value="projeto">Projeto</option><option value="servico_avulso">Serviço avulso</option></select></Field>
      <Field label="Categoria"><input value={form.categoria || ""} onChange={(e) => set("categoria", e.target.value)} placeholder="Ex.: equipe, ferramenta, deslocamento" className={inputClass} /></Field>
      <Field label="Cliente"><select value={form.cliente_id || ""} onChange={(e) => set("cliente_id", e.target.value)} className={inputClass}><option value="">Sem cliente</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Field>
      <Field label="Cliente / fornecedor / favorecido"><input value={form.favorecido || ""} onChange={(e) => set("favorecido", e.target.value)} className={inputClass} /></Field>
      <Field label="Contrato"><select value={form.contrato_id || ""} onChange={(e) => set("contrato_id", e.target.value)} className={inputClass}><option value="">Sem contrato</option>{contratos.map((c) => <option key={c.id} value={c.id}>{c.nome_contrato}</option>)}</select></Field>
      <Field label="Projeto"><select value={form.projeto_id || ""} onChange={(e) => set("projeto_id", e.target.value)} className={inputClass}><option value="">Sem projeto</option>{projetos.map((p) => <option key={p.id} value={p.id}>{p.nome_projeto}</option>)}</select></Field>
      <Field label="Vencimento"><input type="date" value={form.data_vencimento || ""} onChange={(e) => set("data_vencimento", e.target.value)} className={inputClass} /></Field>
      <Field label="Data realizada"><input type="date" value={form.data_pagamento || ""} onChange={(e) => set("data_pagamento", e.target.value)} className={inputClass} /></Field>
      <Field label="Status"><select value={form.status_pagamento || "pendente"} onChange={(e) => set("status_pagamento", e.target.value)} className={inputClass}>{["pendente", "pago", "atrasado", "cancelado"].map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
      <Field label="Método"><select value={form.metodo_pagamento || ""} onChange={(e) => set("metodo_pagamento", e.target.value)} className={inputClass}><option value="">Selecionar...</option>{["pix", "boleto", "cartao", "dinheiro", "transferencia", "outro"].map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
    </div>
    <div className="mt-3"><Field label="Observações"><textarea rows={3} value={form.observacoes || ""} onChange={(e) => set("observacoes", e.target.value)} className={`${inputClass} resize-none`} /></Field></div>
    <div className="mt-6 flex items-center justify-between"><div>{form.id ? <button onClick={handleDelete} className="text-sm text-red-400">Arquivar</button> : null}</div><div className="flex gap-3"><button onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm">Cancelar</button><button onClick={() => void handleSave()} disabled={saving || !form.registro_financeiro || !(Number(form.total_previsto) > 0)} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Salvando..." : "Salvar lançamento"}</button></div></div>
  </div></div>;
}

function Metric({ label, value }) { return <div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-black sm:text-2xl">{value}</p></div>; }
function Field({ label, children }) { return <label className="block"><span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">{label}</span>{children}</label>; }
const inputClass = "w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none";
