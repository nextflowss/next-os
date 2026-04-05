// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { createCycleFlowFromContract, formatCurrencyBRL, getCurrentMonthRef, getLastDayOfMonth, humanMonthRef, syncCycleMetrics } from "@/lib/nextos";
import { CheckSquare, Plus, RefreshCw, X } from "lucide-react";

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
  const [contratos, setContratos] = useState([]);
  const [catalogo, setCatalogo] = useState([]);
  const [financeiro, setFinanceiro] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);
  const [syncingId, setSyncingId] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const [ciclosData, clientesData, contratosData, catalogoData, financeiroData] = await Promise.all([
        base44.entities.CicloMensal.list("-created_date", 500),
        base44.entities.Cliente.list("-created_date", 500),
        base44.entities.Contrato.list("-created_date", 500),
        base44.entities.Catalogo.list("-created_date", 500),
        base44.entities.Financeiro.list("-created_date", 500),
      ]);
      setCiclos(ciclosData);
      setClientes(clientesData);
      setContratos(contratosData);
      setCatalogo(catalogoData);
      setFinanceiro(financeiroData);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const getCliente = (id) => clientes.find((item) => item.id === id);
  const getContrato = (id) => contratos.find((item) => item.id === id);
  const getProduto = (id) => catalogo.find((item) => item.id === id);
  const getFinanceiro = (cycleId) => financeiro.find((item) => item.ciclo_mensal_id === cycleId);

  const stats = useMemo(() => ({
    ativos: ciclos.filter((item) => item.status_do_ciclo !== "concluido").length,
    risco: ciclos.filter((item) => ["atencao", "critico"].includes(item.saude_do_ciclo)).length,
    concluidos: ciclos.filter((item) => item.status_do_ciclo === "concluido").length,
  }), [ciclos]);

  const handleSync = async (cycleId) => {
    setSyncingId(cycleId);
    try {
      await syncCycleMetrics(cycleId);
      await load();
    } finally {
      setSyncingId("");
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-black">Ciclos mensais</h1>
          <p className="text-white/40 text-sm">Contrato → ciclo → tarefas → financeiro</p>
        </div>
        <button
          onClick={() => setModal({ mode: "create", monthRef: getCurrentMonthRef(), dueDate: getLastDayOfMonth(getCurrentMonthRef()) })}
          className="flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-4 py-2.5 rounded-xl text-sm"
        >
          <Plus className="w-4 h-4" /> Novo ciclo
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: "Ciclos ativos", value: stats.ativos },
          { label: "Em atenção", value: stats.risco },
          { label: "Concluídos", value: stats.concluidos },
        ].map((card) => (
          <div key={card.label} className="bg-card border border-border rounded-2xl p-4">
            <p className="text-white/40 text-xs mb-1">{card.label}</p>
            <p className="text-2xl font-black text-white">{card.value}</p>
          </div>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <div className="w-8 h-8 border-4 border-white/10 border-t-next-pink rounded-full animate-spin" />
        </div>
      ) : ciclos.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-10 text-center text-white/30">Nenhum ciclo cadastrado.</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {ciclos.map((ciclo) => {
            const cliente = getCliente(ciclo.cliente_id);
            const contrato = getContrato(ciclo.contrato_id);
            const produto = getProduto(ciclo.produto_id || contrato?.produto_catalogo_id);
            const financeiroItem = getFinanceiro(ciclo.id);
            return (
              <div key={ciclo.id} className="bg-card border border-border rounded-2xl p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-white font-bold text-lg">{ciclo.nome_ciclo}</h3>
                    <p className="text-white/40 text-sm">{cliente?.nome || "Cliente não localizado"}</p>
                    <p className="text-white/30 text-xs mt-1">{humanMonthRef(ciclo.mes_referencia)} • prazo {ciclo.prazo_do_mes || "—"}</p>
                  </div>
                  <div className="text-right">
                    <span className={`text-xs font-medium px-2 py-1 rounded-full border capitalize ${SAUDE_COLORS[ciclo.saude_do_ciclo] || "border-white/10 text-white/40"}`}>{ciclo.saude_do_ciclo}</span>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="flex justify-between text-xs text-white/40 mb-1">
                    <span>Progresso operacional</span>
                    <span>{ciclo.percentual_do_ciclo || 0}%</span>
                  </div>
                  <div className="h-2 bg-white/10 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-next-pink to-next-cyan rounded-full" style={{ width: `${ciclo.percentual_do_ciclo || 0}%` }} />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
                  <Info label="Status" value={ciclo.status_do_ciclo?.replaceAll("_", " ")} badgeClass={STATUS_COLORS[ciclo.status_do_ciclo]} />
                  <Info label="Tarefas" value={`${ciclo.tarefas_concluidas || 0}/${ciclo.total_tarefas || 0}`} icon={<CheckSquare className="w-4 h-4 text-next-cyan" />} />
                  <Info label="Financeiro" value={financeiroItem ? formatCurrencyBRL(financeiroItem.total_previsto) : "Não gerado"} />
                </div>

                <div className="mt-4 pt-4 border-t border-white/5 flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <p className="text-white/50 text-sm">{contrato?.nome_contrato || "Sem contrato vinculado"}</p>
                    <p className="text-white/30 text-xs">{produto?.nome_produto || "Sem produto"}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setModal({ ...ciclo, mode: "edit" })} className="text-sm text-white/50 hover:text-white transition-colors">Editar</button>
                    <button
                      onClick={() => handleSync(ciclo.id)}
                      disabled={syncingId === ciclo.id}
                      className="inline-flex items-center gap-2 bg-next-cyan/15 hover:bg-next-cyan/20 text-next-cyan px-3 py-2 rounded-xl text-sm font-semibold disabled:opacity-50"
                    >
                      <RefreshCw className={`w-4 h-4 ${syncingId === ciclo.id ? "animate-spin" : ""}`} />
                      Recalcular
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modal && (
        <CicloModal
          modal={modal}
          contratos={contratos}
          clientes={clientes}
          catalogo={catalogo}
          onClose={() => setModal(null)}
          onSave={load}
        />
      )}
    </div>
  );
}

function CicloModal({ modal, contratos, clientes, catalogo, onClose, onSave }) {
  const [form, setForm] = useState(
    modal.mode === "edit"
      ? modal
      : {
          contractId: "",
          monthRef: modal.monthRef || getCurrentMonthRef(),
          dueDate: modal.dueDate || getLastDayOfMonth(modal.monthRef || getCurrentMonthRef()),
          overwriteTasks: false,
        }
  );
  const [saving, setSaving] = useState(false);

  const selectedContract = contratos.find((item) => item.id === (form.contractId || form.contrato_id));
  const selectedClient = clientes.find((item) => item.id === (selectedContract?.cliente_id || form.cliente_id));
  const selectedProduct = catalogo.find((item) => item.id === (selectedContract?.produto_catalogo_id || form.produto_id));

  const handleSave = async () => {
    setSaving(true);
    try {
      if (modal.mode === "edit") {
        await base44.entities.CicloMensal.update(form.id, {
          nome_ciclo: form.nome_ciclo,
          cliente_id: form.cliente_id,
          contrato_id: form.contrato_id,
          produto_id: form.produto_id,
          mes_referencia: form.mes_referencia,
          prazo_do_mes: form.prazo_do_mes,
          status_do_ciclo: form.status_do_ciclo,
          saude_do_ciclo: form.saude_do_ciclo,
          observacoes_pendencias: form.observacoes_pendencias,
          pasta_drive: form.pasta_drive,
        });
        await syncCycleMetrics(form.id);
      } else {
        await createCycleFlowFromContract({
          contractId: form.contractId,
          monthRef: form.monthRef,
          dueDate: form.dueDate,
          overwriteTasks: form.overwriteTasks,
        });
      }
      onSave();
      onClose();
    } catch (error) {
      window.alert(error.message || "Não foi possível salvar o ciclo.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!form.id || !window.confirm("Excluir este ciclo?")) return;
    await base44.entities.CicloMensal.delete(form.id);
    onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-2xl max-h-[92vh] overflow-y-auto" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-black text-white">{modal.mode === "edit" ? "Editar ciclo" : "Novo ciclo do mês"}</h2>
          <button onClick={onClose} className="text-white/40 hover:text-white"><X className="w-5 h-5" /></button>
        </div>

        {modal.mode === "edit" ? (
          <div className="space-y-3">
            <Field label="Nome do ciclo">
              <input value={form.nome_ciclo || ""} onChange={(event) => setForm((current) => ({ ...current, nome_ciclo: event.target.value }))} className={inputClass} />
            </Field>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="Mês referência">
                <input value={form.mes_referencia || ""} onChange={(event) => setForm((current) => ({ ...current, mes_referencia: event.target.value }))} className={inputClass} />
              </Field>
              <Field label="Prazo do mês">
                <input type="date" value={form.prazo_do_mes || ""} onChange={(event) => setForm((current) => ({ ...current, prazo_do_mes: event.target.value }))} className={inputClass} />
              </Field>
              <Field label="Status">
                <select value={form.status_do_ciclo || "planejamento"} onChange={(event) => setForm((current) => ({ ...current, status_do_ciclo: event.target.value }))} className={inputClass}>
                  {["planejamento", "em_andamento", "revisao", "aprovacao", "concluido", "atrasado"].map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </Field>
              <Field label="Saúde">
                <select value={form.saude_do_ciclo || "bom"} onChange={(event) => setForm((current) => ({ ...current, saude_do_ciclo: event.target.value }))} className={inputClass}>
                  {["otimo", "bom", "atencao", "critico"].map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Pasta do mês">
              <input value={form.pasta_drive || ""} onChange={(event) => setForm((current) => ({ ...current, pasta_drive: event.target.value }))} className={inputClass} />
            </Field>
            <Field label="Observações / pendências">
              <textarea rows={4} value={form.observacoes_pendencias || ""} onChange={(event) => setForm((current) => ({ ...current, observacoes_pendencias: event.target.value }))} className={`${inputClass} resize-none`} />
            </Field>
          </div>
        ) : (
          <div className="space-y-3">
            <Field label="Contrato base *">
              <select value={form.contractId || ""} onChange={(event) => setForm((current) => ({ ...current, contractId: event.target.value }))} className={inputClass}>
                <option value="">Selecionar...</option>
                {contratos.filter((item) => item.status_contrato !== "encerrado").map((contrato) => (
                  <option key={contrato.id} value={contrato.id}>{contrato.nome_contrato}</option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="Mês referência">
                <input value={form.monthRef || ""} onChange={(event) => setForm((current) => ({ ...current, monthRef: event.target.value, dueDate: getLastDayOfMonth(event.target.value) || current.dueDate }))} placeholder="2026-04" className={inputClass} />
              </Field>
              <Field label="Prazo do mês">
                <input type="date" value={form.dueDate || ""} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} className={inputClass} />
              </Field>
            </div>
            <label className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-white/70">
              <input type="checkbox" checked={!!form.overwriteTasks} onChange={(event) => setForm((current) => ({ ...current, overwriteTasks: event.target.checked }))} className="accent-pink-500" />
              Regenerar tarefas se o ciclo já existir
            </label>
            <div className="bg-secondary border border-border rounded-2xl p-4">
              <p className="text-white text-sm font-semibold">Prévia do fluxo que será criado</p>
              <p className="text-white/40 text-sm mt-1">Cliente: {selectedClient?.nome || "—"}</p>
              <p className="text-white/40 text-sm">Plano: {selectedProduct?.nome_produto || "—"}</p>
              <p className="text-white/40 text-sm">Mês: {humanMonthRef(form.monthRef)}</p>
              <p className="text-white/40 text-sm">Tarefas padrão: 8</p>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between mt-6 gap-3">
          <div>
            {modal.mode === "edit" && (
              <button onClick={handleDelete} className="text-sm text-red-400 hover:text-red-300 transition-colors">Excluir ciclo</button>
            )}
          </div>
          <div className="flex gap-3">
            <button onClick={onClose} className="bg-secondary border border-border text-white/60 px-4 py-2.5 rounded-xl text-sm">Cancelar</button>
            <button onClick={handleSave} disabled={saving || (modal.mode !== "edit" && !form.contractId)} className="bg-next-pink text-white font-semibold px-4 py-2.5 rounded-xl text-sm disabled:opacity-50">
              {saving ? "Salvando..." : modal.mode === "edit" ? "Salvar ciclo" : "Criar ciclo completo"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-white/40 text-xs uppercase tracking-widest block mb-1">{label}</span>
      {children}
    </label>
  );
}

function Info({ label, value, icon, badgeClass }) {
  return (
    <div className="bg-secondary border border-border rounded-xl p-3">
      <p className="text-white/30 text-xs mb-1">{label}</p>
      <div className="flex items-center gap-2">
        {icon}
        {badgeClass ? (
          <span className={`text-xs px-2 py-1 rounded-full border capitalize ${badgeClass}`}>{value}</span>
        ) : (
          <p className="text-white text-sm font-medium">{value}</p>
        )}
      </div>
    </div>
  );
}

const inputClass = "w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-next-pink/50";
