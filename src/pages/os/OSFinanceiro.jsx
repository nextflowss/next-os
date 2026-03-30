import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Plus, X } from "lucide-react";

const STATUS_C = {
  pendente: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  pago: "bg-green-500/10 text-green-400 border-green-500/20",
  atrasado: "bg-red-500/10 text-red-400 border-red-500/20",
  cancelado: "bg-white/5 text-white/30 border-white/10",
};

export default function OSFinanceiro() {
  const [items, setItems] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    Promise.all([
      base44.entities.Financeiro.list("-created_date"),
      base44.entities.Cliente.list(),
    ]).then(([f, c]) => { setItems(f); setClientes(c); setLoading(false); }).catch(() => setLoading(false));
  };

  useEffect(load, []);

  const getCliente = (id) => clientes.find(c => c.id === id);
  const totalPrevisto = items.reduce((acc, i) => acc + (i.total_previsto || 0), 0);
  const totalPago = items.filter(i => i.status_pagamento === "pago").reduce((acc, i) => acc + (i.valor_mensal || 0), 0);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-black">Financeiro & Renovação</h1>
          <p className="text-white/40 text-sm">{items.length} registros</p>
        </div>
        <button
          onClick={() => setModal({ status_pagamento: "pendente", saude_financeira: "em_dia" })}
          className="flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-4 py-2.5 rounded-xl text-sm"
        >
          <Plus className="w-4 h-4" /> Novo Registro
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: "Total Previsto", value: `R$ ${totalPrevisto.toLocaleString("pt-BR")}`, color: "text-white" },
          { label: "Total Pago", value: `R$ ${totalPago.toLocaleString("pt-BR")}`, color: "text-green-400" },
          { label: "Pendentes", value: items.filter(i => i.status_pagamento === "pendente").length, color: "text-yellow-400" },
        ].map((s, i) => (
          <div key={i} className="bg-card border border-border rounded-2xl p-4">
            <p className="text-white/40 text-xs mb-1">{s.label}</p>
            <p className={`text-2xl font-black ${s.color}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-8 h-8 border-4 border-white/10 border-t-next-pink rounded-full animate-spin" />
        </div>
      ) : (
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/5">
                  {["Registro", "Cliente", "Valor", "Vencimento", "Status", ""].map(h => (
                    <th key={h} className="text-left px-4 py-3 text-white/30 text-xs font-semibold uppercase tracking-widest">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr><td colSpan={6} className="py-16 text-center text-white/30">Nenhum registro financeiro.</td></tr>
                ) : items.map(item => {
                  const cliente = getCliente(item.cliente_id);
                  return (
                    <tr key={item.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.02] transition-colors">
                      <td className="px-4 py-3 text-white text-sm font-medium">{item.registro_financeiro}</td>
                      <td className="px-4 py-3 text-white/60 text-sm">{cliente?.nome || "-"}</td>
                      <td className="px-4 py-3">
                        <span className="text-white font-semibold text-sm">R$ {(item.valor_mensal || 0).toLocaleString("pt-BR")}</span>
                        {item.verba_anuncio > 0 && <span className="text-white/30 text-xs ml-1">+ R$ {item.verba_anuncio.toLocaleString("pt-BR")}</span>}
                      </td>
                      <td className="px-4 py-3 text-white/50 text-sm">{item.data_vencimento || "-"}</td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full border capitalize ${STATUS_C[item.status_pagamento] || ""}`}>{item.status_pagamento}</span>
                      </td>
                      <td className="px-4 py-3">
                        <button onClick={() => setModal(item)} className="text-white/30 hover:text-white text-xs">Editar</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modal && <FinanceiroModal item={modal.id ? modal : null} clientes={clientes} onClose={() => setModal(null)} onSave={load} />}
    </div>
  );
}

function FinanceiroModal({ item, clientes, onClose, onSave }) {
  const [form, setForm] = useState(item || { registro_financeiro: "", cliente_id: "", valor_mensal: 0, verba_anuncio: 0, status_pagamento: "pendente" });
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    const data = { ...form, total_previsto: (parseFloat(form.valor_mensal) || 0) + (parseFloat(form.verba_anuncio) || 0) };
    if (form.id) await base44.entities.Financeiro.update(form.id, data);
    else await base44.entities.Financeiro.create(data);
    setSaving(false);
    onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-black">{form.id ? "Editar" : "Novo Registro"}</h2>
          <button onClick={onClose}><X className="w-5 h-5 text-white/40" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Registro *</label>
            <input type="text" value={form.registro_financeiro || ""} onChange={e => setForm(f => ({ ...f, registro_financeiro: e.target.value }))} placeholder="ex: Fevereiro 2025 - DS CELL" className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50" />
          </div>
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Cliente</label>
            <select value={form.cliente_id || ""} onChange={e => setForm(f => ({ ...f, cliente_id: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
              <option value="">—</option>
              {clientes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Valor Mensal (R$)</label>
              <input type="number" value={form.valor_mensal || ""} onChange={e => setForm(f => ({ ...f, valor_mensal: parseFloat(e.target.value) || 0 }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50" />
            </div>
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Verba Anúncio (R$)</label>
              <input type="number" value={form.verba_anuncio || ""} onChange={e => setForm(f => ({ ...f, verba_anuncio: parseFloat(e.target.value) || 0 }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50" />
            </div>
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Vencimento</label>
              <input type="date" value={form.data_vencimento || ""} onChange={e => setForm(f => ({ ...f, data_vencimento: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none" />
            </div>
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Status</label>
              <select value={form.status_pagamento || "pendente"} onChange={e => setForm(f => ({ ...f, status_pagamento: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
                {["pendente", "pago", "atrasado", "cancelado"].map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
        </div>
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 bg-secondary border border-border text-white/60 py-2.5 rounded-xl text-sm">Cancelar</button>
          <button onClick={handleSave} disabled={saving || !form.registro_financeiro} className="flex-1 bg-next-pink text-white font-semibold py-2.5 rounded-xl text-sm disabled:opacity-50">
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}