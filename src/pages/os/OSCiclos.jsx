import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Plus, X, RefreshCw } from "lucide-react";

const SAUDE_COLORS = {
  otimo: "bg-green-500/10 text-green-400 border-green-500/20",
  bom: "bg-next-cyan/10 text-next-cyan border-next-cyan/20",
  atencao: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  critico: "bg-red-500/10 text-red-400 border-red-500/20",
};
const STATUS_COLORS = {
  planejamento: "bg-white/5 text-white/50 border-white/10",
  em_andamento: "bg-next-cyan/10 text-next-cyan border-next-cyan/20",
  revisao: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  aprovacao: "bg-next-purple/10 text-next-purple border-next-purple/20",
  concluido: "bg-green-500/10 text-green-400 border-green-500/20",
  atrasado: "bg-red-500/10 text-red-400 border-red-500/20",
};

export default function OSCiclos() {
  const [ciclos, setCiclos] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    Promise.all([
      base44.entities.CicloMensal.list("-created_date"),
      base44.entities.Cliente.list(),
    ]).then(([c, cl]) => { setCiclos(c); setClientes(cl); setLoading(false); }).catch(() => setLoading(false));
  };

  useEffect(load, []);

  const getCliente = (id) => clientes.find(c => c.id === id);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-black">Ciclos Mensais</h1>
          <p className="text-white/40 text-sm">{ciclos.length} ciclos</p>
        </div>
        <button onClick={() => setModal({ status_do_ciclo: "planejamento", saude_do_ciclo: "bom", percentual_do_ciclo: 0 })} className="flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-4 py-2.5 rounded-xl text-sm">
          <Plus className="w-4 h-4" /> Novo Ciclo
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40"><div className="w-8 h-8 border-4 border-white/10 border-t-next-pink rounded-full animate-spin" /></div>
      ) : ciclos.length === 0 ? (
        <div className="text-center py-20 text-white/30">Nenhum ciclo cadastrado.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {ciclos.map(ciclo => {
            const cliente = getCliente(ciclo.cliente_id);
            const pct = ciclo.total_tarefas > 0 ? Math.round((ciclo.tarefas_concluidas / ciclo.total_tarefas) * 100) : ciclo.percentual_do_ciclo || 0;
            return (
              <div key={ciclo.id} className="bg-card border border-border rounded-2xl p-5 hover:border-white/20 transition-all">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <h3 className="text-white font-bold">{ciclo.nome_ciclo}</h3>
                    {cliente && <p className="text-white/40 text-xs mt-0.5">{cliente.nome}</p>}
                    <p className="text-white/30 text-xs">{ciclo.mes_referencia}</p>
                  </div>
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full border capitalize ${SAUDE_COLORS[ciclo.saude_do_ciclo] || ""}`}>
                    {ciclo.saude_do_ciclo}
                  </span>
                </div>

                <div className="mb-3">
                  <div className="flex justify-between text-xs text-white/40 mb-1">
                    <span>Progresso</span>
                    <span>{pct}%</span>
                  </div>
                  <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-next-pink to-next-cyan rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className={`text-xs px-2 py-0.5 rounded-full border capitalize ${STATUS_COLORS[ciclo.status_do_ciclo] || ""}`}>
                    {ciclo.status_do_ciclo?.replace("_", " ")}
                  </span>
                  <span className="text-white/30 text-xs">{ciclo.tarefas_concluidas || 0}/{ciclo.total_tarefas || 0} tarefas</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modal && (
        <CicloModal
          ciclo={modal.id ? modal : null}
          clientes={clientes}
          onClose={() => setModal(null)}
          onSave={load}
        />
      )}
    </div>
  );
}

function CicloModal({ ciclo, clientes, onClose, onSave }) {
  const [form, setForm] = useState(ciclo || { nome_ciclo: "", cliente_id: "", mes_referencia: "", status_do_ciclo: "planejamento", saude_do_ciclo: "bom", percentual_do_ciclo: 0, total_tarefas: 0, tarefas_concluidas: 0 });
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    if (form.id) await base44.entities.CicloMensal.update(form.id, form);
    else await base44.entities.CicloMensal.create(form);
    setSaving(false);
    onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-black">{form.id ? "Editar Ciclo" : "Novo Ciclo"}</h2>
          <button onClick={onClose}><X className="w-5 h-5 text-white/40" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Nome do Ciclo *</label>
            <input type="text" value={form.nome_ciclo || ""} onChange={e => setForm(f => ({ ...f, nome_ciclo: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50" />
          </div>
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Cliente</label>
            <select value={form.cliente_id || ""} onChange={e => setForm(f => ({ ...f, cliente_id: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
              <option value="">Selecionar...</option>
              {clientes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Mês de Referência</label>
            <input type="text" value={form.mes_referencia || ""} onChange={e => setForm(f => ({ ...f, mes_referencia: e.target.value }))} placeholder="ex: 2025-01" className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Status</label>
              <select value={form.status_do_ciclo || "planejamento"} onChange={e => setForm(f => ({ ...f, status_do_ciclo: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
                {["planejamento", "em_andamento", "revisao", "aprovacao", "concluido", "atrasado"].map(s => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
              </select>
            </div>
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Saúde</label>
              <select value={form.saude_do_ciclo || "bom"} onChange={e => setForm(f => ({ ...f, saude_do_ciclo: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
                {["otimo", "bom", "atencao", "critico"].map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Observações</label>
            <textarea rows={2} value={form.observacoes_pendencias || ""} onChange={e => setForm(f => ({ ...f, observacoes_pendencias: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none resize-none" />
          </div>
        </div>
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 bg-secondary border border-border text-white/60 py-2.5 rounded-xl text-sm">Cancelar</button>
          <button onClick={handleSave} disabled={saving || !form.nome_ciclo} className="flex-1 bg-next-pink text-white font-semibold py-2.5 rounded-xl text-sm disabled:opacity-50">
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}