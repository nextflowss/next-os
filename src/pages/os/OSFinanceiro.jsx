// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { formatCurrencyBRL, syncFinancialRecord } from "@/lib/nextos";
import { Plus, RefreshCw, X } from "lucide-react";

const STATUS_C = {
  pendente: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  pago: "bg-green-500/10 text-green-400 border-green-500/20",
  atrasado: "bg-red-500/10 text-red-400 border-red-500/20",
  cancelado: "bg-white/5 text-white/30 border-white/10",
};

const SAUDE_C = {
  em_dia: "text-green-400",
  atencao: "text-yellow-400",
  atrasado: "text-red-400",
  inadimplente: "text-red-500",
};

export default function OSFinanceiro() {
  const [items, setItems] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [contratos, setContratos] = useState([]);
  const [ciclos, setCiclos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [syncingId, setSyncingId] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const [financeiroData, clientesData, contratosData, ciclosData] = await Promise.all([
        base44.entities.Financeiro.list("-created_date", 500),
        base44.entities.Cliente.list("-created_date", 500),
        base44.entities.Contrato.list("-created_date", 500),
        base44.entities.CicloMensal.list("-created_date", 500),
      ]);
      setItems(financeiroData);
      setClientes(clientesData);
      setContratos(contratosData);
      setCiclos(ciclosData);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const getCliente = (id) => clientes.find((item) => item.id === id);
  const getContrato = (id) => contratos.find((item) => item.id === id);
  const getCiclo = (id) => ciclos.find((item) => item.id === id);

  const totals = useMemo(() => ({
    previsto: items.reduce((acc, item) => acc + Number(item.total_previsto || 0), 0),
    pago: items.filter((item) => item.status_pagamento === "pago").reduce((acc, item) => acc + Number(item.total_previsto || 0), 0),
    pendente: items.filter((item) => item.status_pagamento === "pendente").length,
  }), [items]);

  const handleSync = async (recordId) => {
    setSyncingId(recordId);
    try {
      await syncFinancialRecord(recordId);
      await load();
    } finally {
      setSyncingId("");
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black">Financeiro & renovação</h1>
          <p className="text-muted-foreground text-sm">Receita prevista, pagamentos e vencimentos</p>
        </div>
        <button onClick={() => setModal({ status_pagamento: "pendente", saude_financeira: "em_dia", renovacao: true })} className="flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-4 py-2.5 rounded-xl text-sm">
          <Plus className="w-4 h-4" /> Novo registro
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[{ label: "Total previsto", value: formatCurrencyBRL(totals.previsto) }, { label: "Total pago", value: formatCurrencyBRL(totals.pago) }, { label: "Pendentes", value: totals.pendente }].map((card) => (
          <div key={card.label} className="bg-card border border-border rounded-2xl p-4"><p className="text-muted-foreground text-xs mb-1">{card.label}</p><p className="text-2xl font-black text-foreground">{card.value}</p></div>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-48"><div className="w-8 h-8 border-4 border-white/10 border-t-next-pink rounded-full animate-spin" /></div>
      ) : items.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-10 text-center text-muted-foreground">Nenhum registro financeiro encontrado.</div>
      ) : (
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px]">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-4 py-3 text-foreground/40 text-xs font-semibold uppercase tracking-widest">Registro</th>
                  <th className="hidden md:table-cell text-left px-4 py-3 text-foreground/40 text-xs font-semibold uppercase tracking-widest">Cliente</th>
                  <th className="hidden lg:table-cell text-left px-4 py-3 text-foreground/40 text-xs font-semibold uppercase tracking-widest">Ciclo / Contrato</th>
                  <th className="text-left px-4 py-3 text-foreground/40 text-xs font-semibold uppercase tracking-widest">Previsto</th>
                  <th className="hidden md:table-cell text-left px-4 py-3 text-foreground/40 text-xs font-semibold uppercase tracking-widest">Vencimento</th>
                  <th className="hidden md:table-cell text-left px-4 py-3 text-foreground/40 text-xs font-semibold uppercase tracking-widest">Saúde</th>
                  <th className="text-left px-4 py-3 text-foreground/40 text-xs font-semibold uppercase tracking-widest">Status</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const cliente = getCliente(item.cliente_id);
                  const contrato = getContrato(item.contrato_id);
                  const ciclo = getCiclo(item.ciclo_mensal_id);
                  return (
                    <tr
                      key={item.id}
                      className="border-b border-border last:border-0 hover:bg-foreground/[0.02] transition-colors"
                      onClick={() => setModal(item)}
                      style={{ cursor: "pointer" }}
                    >
                      <td className="px-4 py-3 text-sm text-foreground font-medium">{item.registro_financeiro}</td>
                      <td className="hidden md:table-cell px-4 py-3 text-sm text-foreground/60">{cliente?.nome || "—"}</td>
                      <td className="hidden lg:table-cell px-4 py-3 text-sm text-foreground/50"><p>{ciclo?.nome_ciclo || "Sem ciclo"}</p><p className="text-xs mt-1">{contrato?.nome_contrato || "Sem contrato"}</p></td>
                      <td className="px-4 py-3 text-sm text-foreground"><p>{formatCurrencyBRL(item.total_previsto)}</p><p className="text-xs text-foreground/40 mt-1">mensal {formatCurrencyBRL(item.valor_mensal)} • mídia {formatCurrencyBRL(item.verba_anuncio)}</p></td>
                      <td className="hidden md:table-cell px-4 py-3 text-sm text-foreground/50"><p>{item.data_vencimento || "—"}</p><p className="text-xs mt-1">{item.dias_para_vencer ?? "—"} dias</p></td>
                      <td className={`hidden md:table-cell px-4 py-3 text-sm font-medium capitalize ${SAUDE_C[item.saude_financeira] || "text-white/40"}`}>{item.saude_financeira || "—"}</td>
                      <td className="px-4 py-3"><span className={`text-xs font-medium px-2 py-1 rounded-full border capitalize ${STATUS_C[item.status_pagamento] || "border-white/10 text-white/40"}`}>{item.status_pagamento || "pendente"}</span></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {/* Botão de sincronizar registro. Usa stopPropagation para não abrir a edição ao ser clicado. */}
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              handleSync(item.id);
                            }}
                            className="text-next-cyan hover:text-white text-xs inline-flex items-center gap-1"
                            disabled={syncingId === item.id}
                          >
                            <RefreshCw className={`w-3 h-3 ${syncingId === item.id ? "animate-spin" : ""}`} /> Sync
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

      {modal && <FinanceiroModal item={modal.id ? modal : null} clientes={clientes} contratos={contratos} ciclos={ciclos} onClose={() => setModal(null)} onSave={load} />}
    </div>
  );
}

function FinanceiroModal({ item, clientes, contratos, ciclos, onClose, onSave }) {
  const [form, setForm] = useState(item || { registro_financeiro: "", status_pagamento: "pendente", saude_financeira: "em_dia", renovacao: true, valor_mensal: 0, verba_anuncio: 0 });
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    const payload = {
      ...form,
      valor_mensal: Number(form.valor_mensal || 0),
      verba_anuncio: Number(form.verba_anuncio || 0),
      total_previsto: Number(form.valor_mensal || 0) + Number(form.verba_anuncio || 0),
    };
    let result;
    if (form.id) result = await base44.entities.Financeiro.update(form.id, payload);
    else result = await base44.entities.Financeiro.create(payload);
    if (result?.id) await syncFinancialRecord(result.id);
    setSaving(false);
    onSave();
    onClose();
  };

  const handleDelete = async () => {
    if (!form.id || !window.confirm("Excluir este registro?")) return;
    await base44.entities.Financeiro.delete(form.id);
    onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-2xl max-h-[92vh] overflow-y-auto" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-black">{form.id ? "Editar registro" : "Novo registro"}</h2>
          <button onClick={onClose}><X className="w-5 h-5 text-foreground/40" /></button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field label="Registro *"><input value={form.registro_financeiro || ""} onChange={(event) => setForm((current) => ({ ...current, registro_financeiro: event.target.value }))} className={inputClass} /></Field>
          <Field label="Cliente"><select value={form.cliente_id || ""} onChange={(event) => setForm((current) => ({ ...current, cliente_id: event.target.value }))} className={inputClass}><option value="">Selecionar...</option>{clientes.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.nome}</option>)}</select></Field>
          <Field label="Contrato"><select value={form.contrato_id || ""} onChange={(event) => setForm((current) => ({ ...current, contrato_id: event.target.value }))} className={inputClass}><option value="">Selecionar...</option>{contratos.map((contrato) => <option key={contrato.id} value={contrato.id}>{contrato.nome_contrato}</option>)}</select></Field>
          <Field label="Ciclo mensal"><select value={form.ciclo_mensal_id || ""} onChange={(event) => setForm((current) => ({ ...current, ciclo_mensal_id: event.target.value }))} className={inputClass}><option value="">Selecionar...</option>{ciclos.map((ciclo) => <option key={ciclo.id} value={ciclo.id}>{ciclo.nome_ciclo}</option>)}</select></Field>
          <Field label="Plano"><input value={form.plano || ""} onChange={(event) => setForm((current) => ({ ...current, plano: event.target.value }))} className={inputClass} /></Field>
          <Field label="Status"><select value={form.status_pagamento || "pendente"} onChange={(event) => setForm((current) => ({ ...current, status_pagamento: event.target.value }))} className={inputClass}>{["pendente", "pago", "atrasado", "cancelado"].map((status) => <option key={status} value={status}>{status}</option>)}</select></Field>
          <Field label="Data de pagamento"><input type="date" value={form.data_pagamento || ""} onChange={(event) => setForm((current) => ({ ...current, data_pagamento: event.target.value }))} className={inputClass} /></Field>
          <Field label="Data de vencimento"><input type="date" value={form.data_vencimento || ""} onChange={(event) => setForm((current) => ({ ...current, data_vencimento: event.target.value }))} className={inputClass} /></Field>
          <Field label="Valor mensal (R$)"><input type="number" value={form.valor_mensal || 0} onChange={(event) => setForm((current) => ({ ...current, valor_mensal: event.target.value }))} className={inputClass} /></Field>
          <Field label="Verba de anúncio (R$)"><input type="number" value={form.verba_anuncio || 0} onChange={(event) => setForm((current) => ({ ...current, verba_anuncio: event.target.value }))} className={inputClass} /></Field>
        </div>
        <div className="mt-3 space-y-3">
          <label className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground/70"><input type="checkbox" checked={!!form.renovacao} onChange={(event) => setForm((current) => ({ ...current, renovacao: event.target.checked }))} className="accent-pink-500" /> Renovação habilitada</label>
          <Field label="Observações"><textarea rows={3} value={form.observacoes || ""} onChange={(event) => setForm((current) => ({ ...current, observacoes: event.target.value }))} className={`${inputClass} resize-none`} /></Field>
        </div>
        <div className="flex items-center justify-between mt-6 gap-3">
          <div>{form.id && <button onClick={handleDelete} className="text-sm text-red-400 hover:text-red-300 transition-colors">Excluir registro</button>}</div>
          <div className="flex gap-3"><button onClick={onClose} className="bg-secondary border border-border text-foreground/60 px-4 py-2.5 rounded-xl text-sm">Cancelar</button><button onClick={handleSave} disabled={saving || !form.registro_financeiro} className="bg-next-pink text-white font-semibold px-4 py-2.5 rounded-xl text-sm disabled:opacity-50">{saving ? "Salvando..." : "Salvar registro"}</button></div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return <label className="block"><span className="text-foreground/50 text-xs uppercase tracking-widest block mb-1">{label}</span>{children}</label>;
}

const inputClass = "w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-next-pink/50";