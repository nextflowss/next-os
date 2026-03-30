import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Search, Plus, X, AlertTriangle } from "lucide-react";
import { motion } from "framer-motion";

const STATUS_COLORS = {
  lead: "bg-next-pink/10 text-next-pink border-next-pink/20",
  ativo: "bg-green-500/10 text-green-400 border-green-500/20",
  pausado: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  encerrado: "bg-white/5 text-white/30 border-white/10",
};

function ClienteModal({ cliente, onClose, onSave }) {
  const [form, setForm] = useState(cliente || { nome: "", email: "", telefone_whatsapp: "", instagram: "", site: "", status: "lead", origem: "cadastro_manual" });
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    if (form.id) {
      await base44.entities.Cliente.update(form.id, form);
    } else {
      await base44.entities.Cliente.create(form);
    }
    setSaving(false);
    onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-black">{form.id ? "Editar Cliente" : "Novo Cliente"}</h2>
          <button onClick={onClose} className="text-white/40 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
          {[
            { field: "nome", label: "Nome", required: true },
            { field: "email", label: "E-mail", type: "email" },
            { field: "telefone_whatsapp", label: "Telefone / WhatsApp" },
            { field: "instagram", label: "Instagram" },
            { field: "site", label: "Site" },
            { field: "cidade", label: "Cidade" },
          ].map(({ field, label, type, required }) => (
            <div key={field}>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">{label}{required && " *"}</label>
              <input
                type={type || "text"}
                value={form[field] || ""}
                onChange={e => setForm(f => ({ ...f, [field]: e.target.value }))}
                className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm placeholder-white/20 focus:outline-none focus:border-next-pink/50"
              />
            </div>
          ))}
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Status</label>
            <select
              value={form.status || "lead"}
              onChange={e => setForm(f => ({ ...f, status: e.target.value }))}
              className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50"
            >
              {["lead", "ativo", "pausado", "encerrado"].map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Observações</label>
            <textarea
              rows={3}
              value={form.observacoes || ""}
              onChange={e => setForm(f => ({ ...f, observacoes: e.target.value }))}
              className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm placeholder-white/20 focus:outline-none focus:border-next-pink/50 resize-none"
            />
          </div>
        </div>
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 bg-secondary border border-border text-white/60 py-2.5 rounded-xl text-sm hover:text-white transition-colors">Cancelar</button>
          <button onClick={handleSave} disabled={saving || !form.nome} className="flex-1 bg-next-pink hover:bg-next-pink/90 text-white font-semibold py-2.5 rounded-xl text-sm disabled:opacity-50 transition-all">
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function OSClientes() {
  const [clientes, setClientes] = useState([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("todos");
  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    base44.entities.Cliente.list("-created_date", 100).then(data => {
      setClientes(data);
      setLoading(false);
    }).catch(() => setLoading(false));
  };

  useEffect(load, []);

  const filtered = clientes.filter(c => {
    const matchSearch = !search || c.nome?.toLowerCase().includes(search.toLowerCase()) || c.email?.includes(search) || c.telefone_whatsapp?.includes(search);
    const matchFilter = filter === "todos" || c.status === filter;
    return matchSearch && matchFilter;
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-black text-white">Leads / Clientes</h1>
          <p className="text-white/40 text-sm">{clientes.length} registros</p>
        </div>
        <button onClick={() => setModal({})} className="flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-4 py-2.5 rounded-xl text-sm transition-all">
          <Plus className="w-4 h-4" /> Novo
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
          <input
            type="text"
            placeholder="Buscar por nome, e-mail ou telefone..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-card border border-border rounded-xl pl-10 pr-4 py-2.5 text-white text-sm placeholder-white/30 focus:outline-none focus:border-next-pink/50"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {["todos", "lead", "ativo", "pausado", "encerrado"].map(s => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`px-3 py-2 rounded-xl text-xs font-medium border transition-all capitalize ${filter === s ? "border-next-pink/30 bg-next-pink/10 text-next-pink" : "border-border text-white/40 hover:text-white"}`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-8 h-8 border-4 border-white/10 border-t-next-pink rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 text-white/30">
          <p>Nenhum resultado encontrado.</p>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-white/5">
                  {["Nome", "Contato", "Status", "Origem", "Faturamento", ""].map(h => (
                    <th key={h} className="text-left px-4 py-3 text-white/30 text-xs font-semibold uppercase tracking-widest">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.map((c, i) => (
                  <motion.tr
                    key={c.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: i * 0.03 }}
                    className="border-b border-white/5 last:border-0 hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-next-pink/15 flex items-center justify-center text-next-pink text-xs font-bold">
                          {c.nome?.charAt(0)}
                        </div>
                        <div>
                          <p className="text-white text-sm font-medium flex items-center gap-1">
                            {c.nome}
                            {c.duplicidade_sinalizada && <AlertTriangle className="w-3 h-3 text-yellow-400" title="Possível duplicidade" />}
                          </p>
                          {c.cidade && <p className="text-white/30 text-xs">{c.cidade}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-white/60 text-xs">{c.email}</p>
                      <p className="text-white/40 text-xs">{c.telefone_whatsapp}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full border capitalize ${STATUS_COLORS[c.status] || ""}`}>
                        {c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-white/30 text-xs">{c.origem === "quiz_site_next" ? "Quiz" : "Manual"}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-white/50 text-xs">{c.faturamento_mensal || "-"}</span>
                    </td>
                    <td className="px-4 py-3">
                      <button onClick={() => setModal(c)} className="text-white/30 hover:text-white text-xs transition-colors">Editar</button>
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modal !== null && (
        <ClienteModal
          cliente={modal.id ? modal : null}
          onClose={() => setModal(null)}
          onSave={load}
        />
      )}
    </div>
  );
}