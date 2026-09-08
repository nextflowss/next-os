import { useMemo, useState } from "react";
import { Building2, Landmark, PackagePlus, Pencil, Plus, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { formatCurrencyBRL } from "@/lib/nextos";
import { authorizedDataService } from "@/services/access/access.service";
import { calculateManagerialBalance } from "./profitability";

const CATEGORY_LABELS = {
  equipamento: "Equipamento",
  informatica: "Informática",
  audiovisual: "Audiovisual",
  movel: "Móvel / mobiliário",
  veiculo: "Veículo",
  outro: "Outro",
};

const STATUS_LABELS = {
  ativo: "Ativo",
  baixado: "Baixado",
  vendido: "Vendido",
  descartado: "Descartado",
};

function carryingValue(item) {
  const acquisition = Number(item?.valor_aquisicao || 0);
  const depreciation = Math.max(0, Number(item?.depreciacao_acumulada || 0));
  const residual = Math.max(0, Number(item?.valor_residual || 0));
  return Math.max(residual, acquisition - depreciation, 0);
}

export function BalanceSheetReport({ items = [], patrimonios = [], hasCashAccess = false, canManageAssets = false, onAssetsChanged }) {
  const [assetModal, setAssetModal] = useState(null);
  const activeAssets = useMemo(() => (patrimonios || []).filter((item) => item.arquivado !== true && item.status === "ativo"), [patrimonios]);
  const balance = useMemo(() => calculateManagerialBalance(items, { hasCashAccess, patrimonios: activeAssets }), [items, hasCashAccess, activeAssets]);
  const totalAcquisition = activeAssets.reduce((sum, item) => sum + Number(item.valor_aquisicao || 0), 0);
  const totalDepreciation = activeAssets.reduce((sum, item) => sum + Math.max(0, Number(item.depreciacao_acumulada || 0)), 0);

  return (
    <section id="relatorio-balanco" className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="rounded-xl border border-next-cyan/20 bg-next-cyan/10 p-2 text-next-cyan"><Landmark className="h-5 w-5" /></div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-next-cyan">Business</p>
            <h2 className="mt-1 text-xl font-black">Balanço patrimonial gerencial</h2>
            <p className="mt-1 text-sm text-muted-foreground">Posição financeira incluindo caixa, contas, bens e equipamentos cadastrados no patrimônio.</p>
          </div>
        </div>
        {canManageAssets ? (
          <button type="button" onClick={() => setAssetModal({})} className="inline-flex items-center gap-2 rounded-xl border border-next-cyan/30 bg-next-cyan/10 px-3 py-2 text-sm font-semibold text-next-cyan hover:bg-next-cyan/15">
            <Plus className="h-4 w-4" /> Cadastrar bem
          </button>
        ) : null}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MiniMetric label="Bens ativos" value={String(activeAssets.length)} />
        <MiniMetric label="Custo de aquisição" value={formatCurrencyBRL(totalAcquisition)} />
        <MiniMetric label="Depreciação informada" value={formatCurrencyBRL(totalDepreciation)} />
        <MiniMetric label="Imobilizado líquido" value={formatCurrencyBRL(balance.imobilizado)} />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <BalanceBlock title="Ativo" total={balance.ativo_total} rows={[["Caixa / disponibilidades", balance.caixa], ["Contas a receber", balance.contas_receber], ["Bens e equipamentos (imobilizado)", balance.imobilizado]]} />
        <BalanceBlock title="Passivo" total={balance.passivo_total} rows={[["Contas a pagar", balance.contas_pagar]]} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/30 p-4">
        <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-next-cyan" /><div><p className="text-xs text-muted-foreground">Patrimônio líquido gerencial</p><p className="text-xs text-muted-foreground">Ativo menos passivo registrado</p></div></div>
        <p className={`text-xl font-black ${balance.patrimonio_liquido < 0 ? "text-red-400" : "text-foreground"}`}>{formatCurrencyBRL(balance.patrimonio_liquido)}</p>
      </div>

      <div className="mt-5 overflow-hidden rounded-xl border border-border">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/40 px-4 py-3">
          <div>
            <h3 className="font-bold">Bens patrimoniais</h3>
            <p className="text-xs text-muted-foreground">Equipamentos, computadores, câmeras, móveis, veículos e outros bens da empresa.</p>
          </div>
          {canManageAssets ? <button type="button" onClick={() => setAssetModal({})} className="inline-flex items-center gap-2 text-xs font-semibold text-next-cyan"><PackagePlus className="h-4 w-4" /> Novo bem</button> : null}
        </div>
        {patrimonios.length ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead><tr className="border-b border-border text-left text-[10px] uppercase tracking-widest text-muted-foreground"><th className="px-4 py-3">Bem</th><th className="px-4 py-3">Categoria</th><th className="px-4 py-3 text-right">Aquisição</th><th className="px-4 py-3 text-right">Valor contábil</th><th className="px-4 py-3">Status</th><th className="w-12 px-4 py-3" /></tr></thead>
              <tbody>{patrimonios.map((asset) => (
                <tr key={asset.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3"><p className="font-semibold">{asset.nome}</p><p className="text-[11px] text-muted-foreground">{asset.numero_patrimonio || asset.numero_serie || "Sem identificação patrimonial"}</p></td>
                  <td className="px-4 py-3 text-muted-foreground">{CATEGORY_LABELS[asset.categoria] || asset.categoria}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-semibold">{formatCurrencyBRL(asset.valor_aquisicao)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold">{formatCurrencyBRL(asset.status === "ativo" ? carryingValue(asset) : 0)}</td>
                  <td className="px-4 py-3"><span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${asset.status === "ativo" ? "border-green-500/20 bg-green-500/10 text-green-400" : "border-border bg-muted text-muted-foreground"}`}>{STATUS_LABELS[asset.status] || asset.status}</span></td>
                  <td className="px-4 py-3 text-right">{canManageAssets ? <button type="button" onClick={() => setAssetModal(asset)} className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground" title="Editar bem"><Pencil className="h-3.5 w-3.5" /></button> : null}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <div className="p-6 text-center text-sm text-muted-foreground">Nenhum bem patrimonial cadastrado. Cadastre os equipamentos e móveis da empresa para que entrem no balanço.</div>}
      </div>

      <p className="mt-3 text-xs text-muted-foreground"><strong>Visão gerencial:</strong> o valor dos bens é calculado por valor de aquisição menos depreciação acumulada, respeitando o valor residual informado. Não substitui o balanço contábil oficial do contador.</p>

      {assetModal ? <AssetModal item={assetModal} onClose={() => setAssetModal(null)} onSaved={async () => { setAssetModal(null); await onAssetsChanged?.(); }} /> : null}
    </section>
  );
}

function AssetModal({ item, onClose, onSaved }) {
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    nome: "", categoria: "equipamento", numero_patrimonio: "", numero_serie: "", descricao: "",
    data_aquisicao: today, valor_aquisicao: 0, depreciacao_acumulada: 0, valor_residual: 0,
    localizacao: "", responsavel: "", status: "ativo", data_baixa: "", motivo_baixa: "", observacoes: "",
    ...item,
  });
  const [saving, setSaving] = useState(false);
  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const save = async () => {
    if (!String(form.nome || "").trim()) return toast.error("Informe o nome do bem.");
    if (!form.data_aquisicao) return toast.error("Informe a data de aquisição.");
    if (!(Number(form.valor_aquisicao) >= 0)) return toast.error("Informe o valor de aquisição.");
    setSaving(true);
    try {
      const data = {
        nome: String(form.nome || "").trim(), categoria: form.categoria || "equipamento",
        numero_patrimonio: String(form.numero_patrimonio || "").trim(), numero_serie: String(form.numero_serie || "").trim(),
        descricao: String(form.descricao || "").trim(), data_aquisicao: form.data_aquisicao,
        valor_aquisicao: Number(form.valor_aquisicao || 0), depreciacao_acumulada: Number(form.depreciacao_acumulada || 0),
        valor_residual: Number(form.valor_residual || 0), localizacao: String(form.localizacao || "").trim(),
        responsavel: String(form.responsavel || "").trim(), status: form.status || "ativo",
        data_baixa: form.status === "ativo" ? "" : (form.data_baixa || today), motivo_baixa: form.status === "ativo" ? "" : String(form.motivo_baixa || "").trim(),
        observacoes: String(form.observacoes || "").trim(),
      };
      if (item?.id) await authorizedDataService.command("Patrimonio", "update", { id: item.id, data });
      else await authorizedDataService.command("Patrimonio", "create", { data });
      toast.success(item?.id ? "Bem patrimonial atualizado." : "Bem patrimonial cadastrado.");
      await onSaved();
    } catch (error) {
      toast.error(error?.message || "Não foi possível salvar o patrimônio.");
    } finally { setSaving(false); }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="os-modal-panel mx-auto my-4 max-h-[calc(100dvh-2rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-start justify-between gap-3"><div><h3 className="text-xl font-black">{item?.id ? "Editar bem patrimonial" : "Cadastrar bem patrimonial"}</h3><p className="mt-1 text-xs text-muted-foreground">Esses dados alimentam o imobilizado do Balanço Patrimonial Gerencial.</p></div><button type="button" onClick={onClose}><X className="h-5 w-5 text-muted-foreground" /></button></div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Bem / ativo *"><input value={form.nome} onChange={(e) => set("nome", e.target.value)} placeholder="Ex.: MacBook Pro M3" className={inputClass} /></Field>
          <Field label="Categoria"><select value={form.categoria} onChange={(e) => set("categoria", e.target.value)} className={inputClass}>{Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="Número patrimonial / etiqueta"><input value={form.numero_patrimonio} onChange={(e) => set("numero_patrimonio", e.target.value)} className={inputClass} /></Field>
          <Field label="Número de série"><input value={form.numero_serie} onChange={(e) => set("numero_serie", e.target.value)} className={inputClass} /></Field>
          <Field label="Data de aquisição *"><input type="date" value={form.data_aquisicao} onChange={(e) => set("data_aquisicao", e.target.value)} className={inputClass} /></Field>
          <Field label="Valor de aquisição (R$) *"><input type="number" min="0" step="0.01" value={form.valor_aquisicao} onChange={(e) => set("valor_aquisicao", e.target.value)} className={inputClass} /></Field>
          <Field label="Depreciação acumulada (R$)"><input type="number" min="0" step="0.01" value={form.depreciacao_acumulada} onChange={(e) => set("depreciacao_acumulada", e.target.value)} className={inputClass} /></Field>
          <Field label="Valor residual (R$)"><input type="number" min="0" step="0.01" value={form.valor_residual} onChange={(e) => set("valor_residual", e.target.value)} className={inputClass} /></Field>
          <Field label="Localização"><input value={form.localizacao} onChange={(e) => set("localizacao", e.target.value)} placeholder="Ex.: Escritório / Sala de edição" className={inputClass} /></Field>
          <Field label="Responsável / custodiante"><input value={form.responsavel} onChange={(e) => set("responsavel", e.target.value)} className={inputClass} /></Field>
          <Field label="Status"><select value={form.status} onChange={(e) => set("status", e.target.value)} className={inputClass}>{Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          {form.status !== "ativo" ? <Field label="Data da baixa"><input type="date" value={form.data_baixa || ""} onChange={(e) => set("data_baixa", e.target.value)} className={inputClass} /></Field> : null}
        </div>
        {form.status !== "ativo" ? <div className="mt-3"><Field label="Motivo da baixa"><input value={form.motivo_baixa || ""} onChange={(e) => set("motivo_baixa", e.target.value)} className={inputClass} /></Field></div> : null}
        <div className="mt-3 grid gap-3 md:grid-cols-2"><Field label="Descrição"><textarea rows={3} value={form.descricao} onChange={(e) => set("descricao", e.target.value)} className={`${inputClass} resize-none`} /></Field><Field label="Observações"><textarea rows={3} value={form.observacoes} onChange={(e) => set("observacoes", e.target.value)} className={`${inputClass} resize-none`} /></Field></div>
        <div className="mt-5 rounded-xl border border-next-cyan/20 bg-next-cyan/5 p-3 text-xs text-muted-foreground"><Building2 className="mr-2 inline h-4 w-4 text-next-cyan" />Valor contábil estimado atual: <strong className="text-foreground">{formatCurrencyBRL(carryingValue(form))}</strong>.</div>
        <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={onClose} className="rounded-xl border border-border px-4 py-2.5 text-sm text-muted-foreground">Cancelar</button><button type="button" onClick={() => void save()} disabled={saving} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Salvando..." : "Salvar patrimônio"}</button></div>
      </div>
    </div>
  );
}

function MiniMetric({ label, value }) {
  return <div className="min-w-0 rounded-xl border border-border bg-secondary/30 p-3 sm:p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 break-words text-base font-black sm:text-lg">{value}</p></div>;
}

function BalanceBlock({ title, total, rows }) {
  return <div className="overflow-hidden rounded-xl border border-border"><div className="flex items-center justify-between bg-secondary/50 px-4 py-3"><h3 className="font-bold">{title}</h3><strong>{formatCurrencyBRL(total)}</strong></div><div className="divide-y divide-border">{rows.map(([label, value]) => <div key={label} className="flex items-center justify-between gap-4 px-4 py-3 text-sm"><span className="text-muted-foreground">{label}</span><span className="whitespace-nowrap font-semibold">{formatCurrencyBRL(value)}</span></div>)}</div></div>;
}

function Field({ label, children }) { return <label className="block"><span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">{label}</span>{children}</label>; }
const inputClass = "w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none";
