// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { SearchableSelect } from "@/components/shared/SearchableSelect";
import { createCycleFlowFromContract, formatCurrencyBRL, getCurrentMonthRef, getLastDayOfMonth, humanMonthRef, syncCycleMetrics } from "@/lib/nextos";
import { CheckSquare, Layers, Plus, RefreshCw, X } from "lucide-react";
import { GerarPecasDialog } from "@/features/os/ciclos/GerarPecasDialog";

const SAUDE_COLORS = {
  otimo: "bg-green-500/10 text-green-400 border-green-500/20",
  bom: "bg-next-cyan/10 text-next-cyan border-next-cyan/20",
  atencao: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  critico: "bg-red-500/10 text-red-400 border-red-500/20",
};

const STATUS_COLORS = {
  planejamento: "bg-muted text-muted-foreground border-border",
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
  const [pecasDialog, setPecasDialog] = useState(null);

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
    void load();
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
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black">Ciclos mensais</h1>
          <p className="text-sm text-muted-foreground">Contrato → ciclo → tarefas → peças → financeiro</p>
        </div>
        <button
          onClick={() => setModal({ mode: "create", monthRef: getCurrentMonthRef(), dueDate: getLastDayOfMonth(getCurrentMonthRef()) })}
          className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white hover:bg-next-pink/90"
        >
          <Plus className="h-4 w-4" /> Novo ciclo
        </button>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: "Ciclos ativos", value: stats.ativos },
          { label: "Em atenção", value: stats.risco },
          { label: "Concluídos", value: stats.concluidos },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="mb-1 text-xs text-muted-foreground">{card.label}</p>
            <p className="text-2xl font-black text-foreground">{card.value}</p>
          </div>
        ))}
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" />
        </div>
      ) : ciclos.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">Nenhum ciclo cadastrado.</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {ciclos.map((ciclo) => {
            const cliente = getCliente(ciclo.cliente_id);
            const contrato = getContrato(ciclo.contrato_id);
            const produto = getProduto(ciclo.produto_id || contrato?.produto_catalogo_id);
            const financeiroItem = getFinanceiro(ciclo.id);
            return (
              <div key={ciclo.id} className="rounded-2xl border border-border bg-card p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-bold text-foreground">{ciclo.nome_ciclo}</h3>
                    <p className="text-sm text-muted-foreground">{cliente?.nome || "Cliente não localizado"}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{humanMonthRef(ciclo.mes_referencia)} • prazo {ciclo.prazo_do_mes || "—"}</p>
                  </div>
                  <div className="text-right">
                    <span className={`rounded-full border px-2 py-1 text-xs font-medium capitalize ${SAUDE_COLORS[ciclo.saude_do_ciclo] || "border-border text-muted-foreground"}`}>{ciclo.saude_do_ciclo}</span>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                    <span>Progresso operacional</span>
                    <span>{ciclo.percentual_do_ciclo || 0}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-foreground/10">
                    <div className="h-full rounded-full bg-gradient-to-r from-next-pink to-next-cyan" style={{ width: `${ciclo.percentual_do_ciclo || 0}%` }} />
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Info label="Status" value={ciclo.status_do_ciclo?.replaceAll("_", " ")} badgeClass={STATUS_COLORS[ciclo.status_do_ciclo]} />
                  <Info label="Tarefas" value={`${ciclo.tarefas_concluidas || 0}/${ciclo.total_tarefas || 0}`} icon={<CheckSquare className="h-4 w-4 text-next-cyan" />} />
                  <Info label="Financeiro" value={financeiroItem ? formatCurrencyBRL(financeiroItem.total_previsto) : "Não gerado"} />
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <div>
                    <p className="text-sm text-foreground/60">{contrato?.nome_contrato || "Sem contrato vinculado"}</p>
                    <p className="text-xs text-muted-foreground">{produto?.nome_produto || "Sem produto"}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setPecasDialog({ ciclo, contrato, produto, cliente })}
                      className="inline-flex items-center gap-2 rounded-xl bg-next-purple/15 px-3 py-2 text-sm font-semibold text-next-purple hover:bg-next-purple/20"
                    >
                      <Layers className="h-4 w-4" />
                      Gerar peças
                    </button>
                    <button onClick={() => setModal({ ...ciclo, mode: "edit" })} className="text-sm text-foreground/50 transition-colors hover:text-foreground">Editar</button>
                    <button
                      onClick={() => void handleSync(ciclo.id)}
                      disabled={syncingId === ciclo.id}
                      className="inline-flex items-center gap-2 rounded-xl bg-next-cyan/15 px-3 py-2 text-sm font-semibold text-next-cyan hover:bg-next-cyan/20 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-4 w-4 ${syncingId === ciclo.id ? "animate-spin" : ""}`} />
                      Recalcular
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modal ? <CicloModal modal={modal} contratos={contratos} clientes={clientes} catalogo={catalogo} onClose={() => setModal(null)} onSave={load} /> : null}

      {pecasDialog && (
        <GerarPecasDialog
          ciclo={pecasDialog.ciclo}
          contrato={pecasDialog.contrato}
          produto={pecasDialog.produto}
          cliente={pecasDialog.cliente}
          onClose={() => setPecasDialog(null)}
          onSuccess={load}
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
        },
  );
  const [saving, setSaving] = useState(false);

  const selectedContract = contratos.find((item) => item.id === (form.contractId || form.contrato_id));
  const selectedClient = clientes.find((item) => item.id === (selectedContract?.cliente_id || form.cliente_id));
  const selectedProduct = catalogo.find((item) => item.id === (selectedContract?.produto_catalogo_id || form.produto_id));

  const contractOptions = contratos
    .filter((item) => item.status_contrato !== "encerrado")
    .sort((a, b) => a.nome_contrato.localeCompare(b.nome_contrato))
    .map((contrato) => ({
      value: contrato.id,
      label: contrato.nome_contrato,
      description: [contrato.codigo_contrato, clientes.find((item) => item.id === contrato.cliente_id)?.nome].filter(Boolean).join(" • "),
    }));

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
          descricao: form.descricao,
          orcamento: form.orcamento !== undefined && form.orcamento !== "" ? Number(form.orcamento) : undefined,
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
      await onSave();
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
    await onSave();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(event) => event.stopPropagation()}>
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-black text-foreground">{modal.mode === "edit" ? "Editar ciclo" : "Novo ciclo do mês"}</h2>
          <button onClick={onClose} className="text-foreground/40 transition-colors hover:text-foreground"><X className="h-5 w-5" /></button>
        </div>

        {modal.mode === "edit" ? (
          <div className="space-y-3">
            <Field label="Nome do ciclo">
              <input value={form.nome_ciclo || ""} onChange={(event) => setForm((current) => ({ ...current, nome_ciclo: event.target.value }))} className={inputClass} />
            </Field>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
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
            <Field label="Descrição do ciclo">
              <textarea rows={3} value={form.descricao || ""} onChange={(event) => setForm((current) => ({ ...current, descricao: event.target.value }))} className={`${inputClass} resize-none`} />
            </Field>
            <Field label="Orçamento do ciclo">
              <input type="number" value={form.orcamento || ""} onChange={(event) => setForm((current) => ({ ...current, orcamento: event.target.value }))} className={inputClass} />
            </Field>
          </div>
        ) : (
          <div className="space-y-3">
            <Field label="Contrato base *">
              <SearchableSelect
                value={form.contractId || ""}
                onChange={(value) => setForm((current) => ({ ...current, contractId: value }))}
                options={contractOptions}
                placeholder="Buscar contrato..."
                searchPlaceholder="Digite o nome ou código do contrato..."
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Field label="Mês referência">
                <input value={form.monthRef || ""} onChange={(event) => setForm((current) => ({ ...current, monthRef: event.target.value, dueDate: getLastDayOfMonth(event.target.value) || current.dueDate }))} placeholder="2026-04" className={inputClass} />
              </Field>
              <Field label="Prazo do mês">
                <input type="date" value={form.dueDate || ""} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} className={inputClass} />
              </Field>
            </div>
            <label className="flex items-center gap-3 rounded-xl border border-border bg-secondary px-4 py-3 text-sm text-foreground/70">
              <input type="checkbox" checked={!!form.overwriteTasks} onChange={(event) => setForm((current) => ({ ...current, overwriteTasks: event.target.checked }))} className="accent-pink-500" />
              Regenerar tarefas e peças se o ciclo já existir
            </label>
            <div className="rounded-2xl border border-border bg-secondary p-4">
              <p className="text-sm font-semibold text-foreground">Prévia do fluxo que será criado</p>
              <p className="mt-1 text-sm text-muted-foreground">Cliente: {selectedClient?.nome || "—"}</p>
              <p className="text-sm text-muted-foreground">Plano: {selectedProduct?.nome_produto || "—"}</p>
              <p className="text-sm text-muted-foreground">Mês: {humanMonthRef(form.monthRef)}</p>
              <p className="text-sm text-muted-foreground">Tarefas padrão: 8</p>
              <p className="text-sm text-muted-foreground">Peça padrão: Criar {selectedProduct?.qtd_videos || 0} vídeos</p>
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between gap-3">
          <div>
            {modal.mode === "edit" ? <button onClick={handleDelete} className="text-sm text-red-400 transition-colors hover:text-red-300">Excluir ciclo</button> : null}
          </div>
          <div className="flex gap-3">
            <button onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/60">Cancelar</button>
            <button onClick={() => void handleSave()} disabled={saving || (modal.mode !== "edit" && !form.contractId)} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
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
      <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Info({ label, value, icon, badgeClass }) {
  return (
    <div className="rounded-xl border border-border bg-secondary p-3">
      <p className="mb-1 text-xs text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        {icon}
        {badgeClass ? <span className={`rounded-full border px-2 py-1 text-xs capitalize ${badgeClass}`}>{value}</span> : <p className="text-sm font-medium text-foreground">{value}</p>}
      </div>
    </div>
  );
}

const inputClass = "w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none placeholder:text-muted-foreground";