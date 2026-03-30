import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Plus, X, Eye, EyeOff } from "lucide-react";

function CatalogoModal({ item, onClose, onSave }) {
  const [form, setForm] = useState(item || { nome_produto: "", resumo_comercial: "", beneficios_comerciais: "", faixa_preco_publica: "", visivel_no_site: false, destaque_site: false, status: "ativo" });
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    if (form.id) await base44.entities.Catalogo.update(form.id, form);
    else await base44.entities.Catalogo.create(form);
    setSaving(false);
    onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-black">{form.id ? "Editar Produto" : "Novo Produto"}</h2>
          <button onClick={onClose} className="text-white/40 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div className="space-y-3">
          {[
            { field: "nome_produto", label: "Nome do Produto", required: true },
            { field: "linha", label: "Linha" },
            { field: "tipo_contrato", label: "Tipo de Contrato" },
            { field: "faixa_preco_publica", label: "Faixa de Preço Pública" },
            { field: "resumo_comercial", label: "Resumo Comercial", textarea: true },
            { field: "beneficios_comerciais", label: "Benefícios Comerciais" },
            { field: "inclui", label: "Inclui", textarea: true },
            { field: "nao_inclui", label: "Não Inclui" },
            { field: "entrega_padrao", label: "Entrega Padrão" },
          ].map(({ field, label, required, textarea }) => (
            <div key={field}>
              <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">{label}{required && " *"}</label>
              {textarea ? (
                <textarea
                  rows={3}
                  value={form[field] || ""}
                  onChange={e => setForm(f => ({ ...f, [field]: e.target.value }))}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50 resize-none"
                />
              ) : (
                <input
                  type="text"
                  value={form[field] || ""}
                  onChange={e => setForm(f => ({ ...f, [field]: e.target.value }))}
                  className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50"
                />
              )}
            </div>
          ))}
          <div className="flex gap-4">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={!!form.visivel_no_site} onChange={e => setForm(f => ({ ...f, visivel_no_site: e.target.checked }))} className="w-4 h-4 accent-pink-500" />
              <span className="text-white/60 text-sm">Visível no Site</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={!!form.destaque_site} onChange={e => setForm(f => ({ ...f, destaque_site: e.target.checked }))} className="w-4 h-4 accent-pink-500" />
              <span className="text-white/60 text-sm">Destaque no Site</span>
            </label>
          </div>
          <div>
            <label className="text-white/40 text-xs uppercase tracking-widest block mb-1">Status</label>
            <select value={form.status || "ativo"} onChange={e => setForm(f => ({ ...f, status: e.target.value }))} className="w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
              {["ativo", "inativo", "rascunho"].map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 bg-secondary border border-border text-white/60 py-2.5 rounded-xl text-sm">Cancelar</button>
          <button onClick={handleSave} disabled={saving || !form.nome_produto} className="flex-1 bg-next-pink text-white font-semibold py-2.5 rounded-xl text-sm disabled:opacity-50">
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function OSCatalogo() {
  const [items, setItems] = useState([]);
  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    base44.entities.Catalogo.list("-created_date").then(data => { setItems(data); setLoading(false); }).catch(() => setLoading(false));
  };

  useEffect(load, []);

  const toggleVisivel = async (item) => {
    await base44.entities.Catalogo.update(item.id, { visivel_no_site: !item.visivel_no_site });
    load();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-black">Catálogo</h1>
          <p className="text-white/40 text-sm">{items.length} produtos</p>
        </div>
        <button onClick={() => setModal({})} className="flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-4 py-2.5 rounded-xl text-sm">
          <Plus className="w-4 h-4" /> Novo Produto
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40"><div className="w-8 h-8 border-4 border-white/10 border-t-next-pink rounded-full animate-spin" /></div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map(item => (
            <div key={item.id} className="bg-card border border-border rounded-2xl p-5 hover:border-white/20 transition-all">
              <div className="flex items-start justify-between mb-3">
                <div className="flex-1">
                  <h3 className="text-white font-bold mb-1">{item.nome_produto}</h3>
                  {item.linha && <span className="text-next-cyan text-xs">{item.linha}</span>}
                </div>
                <button onClick={() => toggleVisivel(item)} className={`p-1.5 rounded-lg transition-colors ${item.visivel_no_site ? "text-green-400 bg-green-400/10" : "text-white/30 hover:text-white"}`} title={item.visivel_no_site ? "Visível no site" : "Oculto"}>
                  {item.visivel_no_site ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-white/40 text-sm leading-relaxed mb-3 line-clamp-2">{item.resumo_comercial}</p>
              {item.faixa_preco_publica && <p className="text-next-cyan text-sm font-semibold mb-3">{item.faixa_preco_publica}</p>}
              <div className="flex items-center justify-between">
                <span className={`text-xs px-2 py-0.5 rounded-full border capitalize ${item.status === "ativo" ? "text-green-400 bg-green-400/10 border-green-400/20" : "text-white/30 border-white/10"}`}>{item.status}</span>
                <button onClick={() => setModal(item)} className="text-white/30 hover:text-white text-xs transition-colors">Editar</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modal !== null && <CatalogoModal item={modal.id ? modal : null} onClose={() => setModal(null)} onSave={load} />}
    </div>
  );
}