import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Plus, X, CheckSquare, Square } from "lucide-react";

const STATUS_C = {
  pendente: "bg-white/5 text-white/50 border-white/10",
  em_andamento: "bg-next-cyan/10 text-next-cyan border-next-cyan/20",
  revisao: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  concluida: "bg-green-500/10 text-green-400 border-green-500/20",
  cancelada: "bg-red-500/10 text-red-400 border-red-500/20",
};
const PRIO_C = {
  baixa: "text-white/30",
  normal: "text-white/50",
  alta: "text-yellow-400",
  urgente: "text-red-400",
};

export default function OSTarefas() {
  const [tarefas, setTarefas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [modal, setModal] = useState(null);
  const [filter, setFilter] = useState("todos");
  const [loading, setLoading] = useState(true);

  const load = () => {
    Promise.all([
      base44.entities.Tarefa.list("-created_date", 200),
      base44.entities.Cliente.list(),
    ]).then(([t, c]) => { setTarefas(t); setClientes(c); setLoading(false); }).catch(() => setLoading(false));
  };

  useEffect(load, []);

  const toggleConcluida = async (tarefa) => {
    await base44.entities.Tarefa.update(tarefa.id, {
      concluida: !tarefa.concluida,
      status: !tarefa.concluida ? "concluida" : "em_andamento"
    });
    load();
  };

  const getCliente = (id) => clientes.find(c => c.id === id);

  const filtered = tarefas.filter(t => {
    if (filter === "pendentes") return !t.concluida;
    if (filter === "concluidas") return t.concluida;
    if (filter === "urgente") return t.prioridade === "urgente";
    return true;
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-black">Tarefas</h1>
          <p className="text-white/40 text-sm">{tarefas.filter(t => !t.concluida).length} pendentes</p>
        </div>
        <button
          onClick={() => setModal({ status: "pendente", prioridade: "normal", concluida: false })}
          className="flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-4 py-2.5 rounded-xl text-sm"
        >
          <Plus className="w-4 h-4" /> Nova Tarefa
        </button>
      </div>

      <div className="flex gap-2 mb-6 flex-wrap">
        {[["todos", "Todas"], ["pendentes", "Pendentes"], ["concluidas", "Concluídas"], ["urgente", "Urgentes"]].map(([val, label]) => (
          <button
            key={val}
            onClick={() => setFilter(val)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${filter === val ? "border-next-pink/30 bg-next-pink/10 text-next-pink" : "border-border text-white/40 hover:text-white"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-8 h-8 border-4 border-white/10 border-t-next-pink rounded-full animate-spin" />
        </div>
      ) : (
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          {filtered.length === 0 ? (
            <div className="py-16 text-center text-white/30">Nenhuma tarefa encontrada.</div>
          ) : (
            filtered.map(t => {
              const cliente = getCliente(t.cliente_id);
              const atrasada = !t.concluida && t.prazo && new Date(t.prazo) < new Date();
              return (
                <div
                  key={t.id}
                  className={`flex items-center gap-3 px-4 py-3 border-b border-white/5 last:border-0 hover:bg-white/[0.02] transition-colors ${atrasada ? "border-l-2 border-l-red-400" : ""}`}
                >
                  <button onClick={() => toggleConcluida(t)} className="flex-shrink-0 text-white/30 hover:text-next-pink transition-colors">
                    {t.concluida ? <CheckSquare className="w-5 h-5 text-green-400" /> : <Square className="w-5 h-5" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium ${t.concluida ? "line-through text-white/30" : "text-white"}`}>{t.titulo}</p>
                    <div className="flex items-center gap-3 mt-0.5">
                      {cliente && <span className="text-white/30 text-xs">{cliente.nome}</span>}
                      {t.responsavel && <span className="text-white/20 text-xs">→ {t.responsavel}</span>}
                      {t.prazo && <span className={`text-xs ${atrasada ? "text-red-400" : "text-white/20"}`}>{t.prazo}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className={`text-xs font-bold uppercase ${PRIO_C[t.prioridade] || ""}`}>{t.prioridade}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full border capitalize ${STATUS_C[t.status] || ""}`}>{t.status?.replace("_", " ")}</span>
                    <button onClick={() => setModal(t)} className="text-white/20 hover:text-white text-xs ml-2">•••</button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {modal && (
        <TarefaModal
          tarefa={modal.id ? modal : null}
          clientes={clientes}
          onClose={() => setModal(null)}
          onSave={load}
        />
      )}
    </div>
  );
}

function TarefaModal({ tarefa, clientes, onClose, onSave }) {
  const [form, setForm] = useState(tarefa || { titulo: "", cliente_id: "", responsavel: "", status: "pendente", prioridade: "normal", concluida: false });
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    if (form.id) await base44.entities.Tarefa.update(form.id, form);
    else await base44.entities.Tarefa.create(form);
    setSaving(false);
    onSave();
    onClose();
  };

  const handleDelete = async () => {
    if (!window.confirm("Excluir esta tarefa?")) return;
    await base44.entities.Tarefa.delete(form.id);
    onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-black">{form.id ? "Editar Tarefa" : "Nova Tarefa"}</h2>
          <button onClick={onClose}><X className="w-5 h-5 text-white/40" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Título *</label>
            <input type="text" value={form.titulo || ""} onChange={e => setForm(f => ({ ...f, titulo: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Cliente</label>
              <select value={form.cliente_id || ""} onChange={e => setForm(f => ({ ...f, cliente_id: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
                <option value="">—</option>
                {clientes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </div>
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Responsável</label>
              <input type="text" value={form.responsavel || ""} onChange={e => setForm(f => ({ ...f, responsavel: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50" />
            </div>
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Prioridade</label>
              <select value={form.prioridade || "normal"} onChange={e => setForm(f => ({ ...f, prioridade: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
                {["baixa", "normal", "alta", "urgente"].map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Prazo</label>
              <input type="date" value={form.prazo || ""} onChange={e => setForm(f => ({ ...f, prazo: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none" />
            </div>
          </div>
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Status</label>
            <select value={form.status || "pendente"} onChange={e => setForm(f => ({ ...f, status: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
              {["pendente", "em_andamento", "revisao", "concluida", "cancelada"].map(s => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
            </select>
          </div>
        </div>
        <div className="flex gap-3 mt-6">
          {form.id && (
            <button onClick={handleDelete} className="bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-2.5 rounded-xl text-sm hover:bg-red-500/20">
              Excluir
            </button>
          )}
          <button onClick={onClose} className="flex-1 bg-secondary border border-border text-white/60 py-2.5 rounded-xl text-sm">Cancelar</button>
          <button onClick={handleSave} disabled={saving || !form.titulo} className="flex-1 bg-next-pink text-white font-semibold py-2.5 rounded-xl text-sm disabled:opacity-50">
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}