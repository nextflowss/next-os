// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Calculator, Check, ChevronDown, CircleHelp, ClipboardList, Plus, Save, Trash2, Wallet } from "lucide-react";
import { accessService, authorizedDataService } from "@/services/access/access.service";
import { findUniqueSplitPayee, selectableSplitPayees } from "@/features/os/financeiro/splitPayeeUsers";
import { percentAsText, normalizePercentDraft, isPercentDraft, onPercentBlur, numericFinancialSplit, percentageDraftError } from "@/features/os/financeiro/splitPercentEditor";
import { lancarDivisaoFinanceira, salvarDivisaoFinanceira } from "@/commands/financeiro/divisao.commands";
import { unwrapCommandResult } from "@/services/core/command-result";
import { useAuth } from "@/lib/AuthContext";
import { formatCurrencyBRL } from "@/lib/nextos";
import { SPLIT_ROLES, SPLIT_PRESETS, presetForProduct, calculateFinancialSplit, validateFinancialSplit } from "@/lib/financial-split";
import { cyclePeriodDisplay } from "@/services/contratos/contract-cycle-period";

function newId() {
  return globalThis.crypto?.randomUUID?.().replaceAll("-", "") || `cargo-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function linesForPreset(key) {
  const preset = SPLIT_PRESETS[key] || SPLIT_PRESETS.audiovisual;
  return preset.lines.map(([cargo, percentual]) => ({
    id: newId(), cargo, percentual, profissional: "",
  }));
}

function initialForm() {
  return {
    titulo: "Nova simulação",
    valor_bruto: 1000,
    reserva_percentual: 14.5,
    aliquota_imposto: 15.5,
    custo_ferramentas: 0,
    outras_despesas: 0,
    produto_catalogo_id: "",
    cliente_id: "",
    contrato_id: "",
    ciclo_mensal_id: "",
    projeto_id: "",
    data_vencimento: new Date().toLocaleDateString("en-CA"),
    linhas: linesForPreset("audiovisual"),
  };
}

const control = "min-h-10 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-next-pink/60";
const head = "mb-1.5 block text-xs font-semibold text-muted-foreground";

function Field({ label, children, hint }) {
  return <label className="min-w-0 block"><span className={head}>{label}</span>{children}{hint ? <span className="mt-1 block text-[11px] text-muted-foreground">{hint}</span> : null}</label>;
}

// Permite apagar o zero e digitar porcentagens como 28,5 no teclado do celular.
function PercentInput({ value, onChange, disabled, label }) {
  return <input type="text" inputMode="decimal" autoComplete="off" maxLength={8}
    aria-label={label} className={control} value={percentAsText(value)}
    disabled={disabled} onFocus={(event) => event.currentTarget.select()}
    onChange={(event) => {
      const draft = normalizePercentDraft(event.target.value);
      if (isPercentDraft(draft)) onChange(draft);
    }}
    onBlur={() => onChange(onPercentBlur(value))}
  />;
}

function CurrencyMetric({ title, value, tone = "normal", hint }) {
  const color = tone === "positive" ? "text-green-400" : tone === "negative" ? "text-red-400" : tone === "accent" ? "text-next-cyan" : "text-foreground";
  return <div className="min-w-0 rounded-xl border border-border bg-secondary/20 px-3 py-3">
    <p className="text-[11px] font-medium text-muted-foreground">{title}</p>
    <p className={`mt-1 break-words text-lg font-black tabular-nums ${color}`}>{formatCurrencyBRL(value)}</p>
    {hint ? <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p> : null}
  </div>;
}

export default function OSSimuladorDivisao() {
  const { canPerform, empresaId } = useAuth();
  const canWrite = canPerform("create", "SimulacaoDivisao") && canPerform("create", "Financeiro");
  const [rows, setRows] = useState({ SimulacaoDivisao: [], Catalogo: [], Cliente: [], Contrato: [], Projeto: [], CicloMensal: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState(initialForm);
  const [selectedId, setSelectedId] = useState("");
  const [recordStatus, setRecordStatus] = useState("rascunho");
  const [preset, setPreset] = useState("audiovisual");
  const [showHistory, setShowHistory] = useState(false);
  // A identidade e usada apenas para preencher o nome existente no payload.
  const [payeeModeByLine, setPayeeModeByLine] = useState({});
  const [staffDirectory, setStaffDirectory] = useState({ empresaId: "", status: "loading", users: [] });
  const staffReady = Boolean(empresaId) && staffDirectory.empresaId === empresaId && staffDirectory.status === "ready";
  const teamPayees = staffReady ? staffDirectory.users : [];
  const staffUnavailable = Boolean(empresaId) && staffDirectory.empresaId === empresaId && staffDirectory.status === "error";

  useEffect(() => {
    let active = true;
    if (!empresaId) {
      setStaffDirectory({ empresaId: "", status: "loading", users: [] });
      return () => { active = false; };
    }
    setStaffDirectory({ empresaId, status: "loading", users: [] });
    // O backend filtra pela empresa e restringe essa consulta ao perfil autorizado.
    accessService.listResponsibleDirectory("Cliente").then((profiles) => {
      if (active) setStaffDirectory({ empresaId, status: "ready", users: selectableSplitPayees(profiles) });
    }).catch(() => {
      if (active) setStaffDirectory({ empresaId, status: "error", users: [] });
    });
    return () => { active = false; };
  }, [empresaId]);

  const load = useCallback(async () => {
    try {
      const data = await authorizedDataService.listResources(["SimulacaoDivisao", "Catalogo", "Cliente", "Contrato", "Projeto", "CicloMensal"]);
      setRows({
        SimulacaoDivisao: (data.SimulacaoDivisao || []).filter(x => !x.arquivado),
        Catalogo: (data.Catalogo || []).filter(x => !x.arquivado && x.status !== "inativo" && x.tipo_item !== "produto"),
        Cliente: (data.Cliente || []).filter(x => !x.arquivado),
        Contrato: (data.Contrato || []).filter(x => !x.arquivado && x.status_contrato !== "encerrado"),
        Projeto: (data.Projeto || []).filter(x => !x.arquivado),
        CicloMensal: (data.CicloMensal || []).filter(x => !x.arquivado),
      });
    } catch (error) {
      toast.error(error?.message || "Não foi possível carregar os dados do simulador.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const editingAllowed = recordStatus === "rascunho" && canWrite && !busy;
  const set = (name, value) => setForm(current => ({ ...current, [name]: value }));

  const numericForm = useMemo(() => numericFinancialSplit(form), [form]);
  const total = useMemo(() => {
    try {
      const draftError = percentageDraftError(form);
      if (draftError) throw new Error(draftError);
      const value = validateFinancialSplit(numericForm);
      return { ...value, error: "" };
    } catch (error) {
      // Enquanto o campo esta vazio, a previa usa 0 sem liberar o salvamento.
      return { ...calculateFinancialSplit(numericForm), error: error?.message || "Confira os valores informados." };
    }
  }, [form, numericForm]);

  const selectedContext = form.ciclo_mensal_id
    ? `ciclo:${form.ciclo_mensal_id}` : form.projeto_id ? `projeto:${form.projeto_id}` : "";

  function updateContext(value) {
    if (!value) {
      setForm(c => ({ ...c, ciclo_mensal_id: "", projeto_id: "" }));
      return;
    }
    const [kind, id] = value.split(":");
    const owner = kind === "ciclo"
      ? rows.CicloMensal.find(x => x.id === id)
      : rows.Projeto.find(x => x.id === id);
    if (!owner) return;
    const productId = kind === "ciclo" ? owner.produto_id : owner.produto_catalogo_id;
    const product = rows.Catalogo.find(x => x.id === productId);
    const recommended = product ? presetForProduct(product) : preset;
    setPreset(recommended);
    setPayeeModeByLine({});
    setForm(c => ({
      ...c,
      ciclo_mensal_id: kind === "ciclo" ? id : "",
      projeto_id: kind === "projeto" ? id : "",
      cliente_id: owner.cliente_id || "",
      contrato_id: owner.contrato_id || "",
      ...(productId ? { produto_catalogo_id: productId } : {}),
      ...(product ? { linhas: linesForPreset(recommended) } : {}),
      titulo: owner.nome_ciclo || owner.nome_projeto || c.titulo,
      ...(kind === "projeto" && Number(owner.valor_venda) > 0 ? { valor_bruto: Number(owner.valor_venda) } : {}),
    }));
  }

  function updateProduct(id) {
    const product = rows.Catalogo.find(x => x.id === id);
    const recommended = product ? presetForProduct(product) : "audiovisual";
    setPreset(recommended);
    setPayeeModeByLine({});
    setForm(c => ({
      ...c, produto_catalogo_id: id, linhas: linesForPreset(recommended),
      titulo: product?.nome_produto || "Nova simulação",
      ...(Number(product?.preco) > 0 ? { valor_bruto: Number(product.preco) } : {}),
    }));
  }

  function updateLine(id, patch) {
    setForm(c => ({ ...c, linhas: c.linhas.map(line => line.id === id ? { ...line, ...patch } : line) }));
  }

  function chooseTemplate(key) {
    setPayeeModeByLine({});
    setPreset(key);
    setForm(c => ({ ...c, linhas: linesForPreset(key) }));
  }

  function newSimulation() {
    setPayeeModeByLine({});
    setForm(initialForm());
    setSelectedId("");
    setRecordStatus("rascunho");
    setPreset("audiovisual");
  }

  function openSimulation(item) {
    setPayeeModeByLine({});
    setSelectedId(item.id);
    setRecordStatus(item.status || "rascunho");
    setForm({
      titulo: item.titulo || "",
      valor_bruto: item.valor_bruto ?? 0,
      reserva_percentual: item.reserva_percentual ?? 14.5,
      aliquota_imposto: item.aliquota_imposto ?? 15.5,
      custo_ferramentas: item.custo_ferramentas ?? 0,
      outras_despesas: item.outras_despesas ?? 0,
      produto_catalogo_id: item.produto_catalogo_id || "",
      cliente_id: item.cliente_id || "",
      contrato_id: item.contrato_id || "",
      ciclo_mensal_id: item.ciclo_mensal_id || "",
      projeto_id: item.projeto_id || "",
      data_vencimento: item.data_vencimento || new Date().toLocaleDateString("en-CA"),
      linhas: (item.linhas || []).map(line => ({ ...line })),
    });
    const product = rows.Catalogo.find(x => x.id === item.produto_catalogo_id);
    setPreset(product ? presetForProduct(product) : "audiovisual");
    setShowHistory(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveAndMaybeLaunch(launch = false) {
    if (busy || !canWrite || recordStatus === "lancada") return;
    if (recordStatus === "parcial") {
      if (!launch || !selectedId) return;
      setBusy("lancar");
      try {
        const result = await lancarDivisaoFinanceira(selectedId);
        setRecordStatus(result.simulation?.status || "lancada");
        toast.success("Lançamentos pendentes concluídos, sem duplicar pagamentos.");
        await load();
      } catch (error) { toast.error(error?.message || "Falha ao concluir lançamento."); }
      finally { setBusy(""); }
      return;
    }
    try {
      const draftError = percentageDraftError(form);
      if (draftError) throw new Error(draftError);
      validateFinancialSplit(numericForm, { forLaunch: launch });
    } catch (error) { toast.error(error.message); return; }
    if (launch && !window.confirm(`Criar ${total.linhas.filter(x => x.valor >= 0.01).length} conta(s) a pagar, totalizando ${formatCurrencyBRL(total.equipe)}, vinculadas à simulação? As contas ficarão pendentes, sem dar baixa no Caixa.`)) return;

    setBusy(launch ? "lancar" : "salvar");
    let savedId = selectedId;
    try {
      const saved = unwrapCommandResult(await salvarDivisaoFinanceira(numericForm, selectedId));
      savedId = saved.id;
      setSelectedId(saved.id);
      setRecordStatus(saved.status || "rascunho");
      if (launch) {
        const result = await lancarDivisaoFinanceira(saved.id);
        setRecordStatus(result.simulation?.status || "lancada");
        toast.success(`${result.ids?.length || 0} conta(s) a pagar vinculada(s), sem gerar pagamento no caixa.`);
      } else {
        toast.success("Simulação salva. Nenhuma despesa foi lançada.");
      }
      await load();
    } catch (error) {
      if (launch && savedId) {
        const current = await authorizedDataService.getRecord("SimulacaoDivisao", savedId).catch(() => null);
        if (current?.status) setRecordStatus(current.status);
      }
      toast.error(error?.message || "Não foi possível concluir a operação.");
      await load();
    } finally { setBusy(""); }
  }

  return <div className="os-page space-y-5 pb-12">
    <div className="os-page-header flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <div className="rounded-xl border border-next-pink/20 bg-next-pink/10 p-2 text-next-pink"><Calculator className="h-5 w-5" /></div>
        <div><h1 className="text-xl font-black sm:text-2xl">Simulador de divisão</h1>
          <p className="mt-1 text-xs leading-5 text-muted-foreground sm:text-sm">Planeje remunerações, confira a margem da empresa e vincule despesas a ciclos ou projetos.</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Link className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-3 text-xs font-semibold" to="/os/financeiro/pagar"><ArrowLeft className="h-4 w-4" /> Contas a pagar</Link>
        <button type="button" onClick={newSimulation} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-next-pink px-3 text-xs font-semibold text-white"><Plus className="h-4 w-4" /> Nova</button>
      </div>
    </div>

    {loading ? <div className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">Carregando catálogo, ciclos e simulações...</div> : null}
    {!canWrite ? <p className="rounded-xl border border-yellow-500/30 p-4 text-sm text-yellow-400">Sua conta permite consultar, mas não gerar novos lançamentos financeiros.</p> : null}
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Dados do serviço</h2>
        <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${recordStatus === "lancada" ? "border-green-500/30 text-green-400" : recordStatus === "parcial" ? "border-amber-500/30 text-amber-400" : "border-border text-muted-foreground"}`}>
          {recordStatus === "lancada" ? "Contas geradas" : recordStatus === "parcial" ? "Retomar lançamento" : selectedId ? "Rascunho salvo" : "Nova simulação"}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Nome da simulação"><input className={control} value={form.titulo} maxLength={150} disabled={!editingAllowed} onChange={e => set("titulo", e.target.value)} /></Field>
        <Field label="Produto ou serviço do catálogo">
          <select className={control} value={form.produto_catalogo_id} disabled={!editingAllowed} onChange={e => updateProduct(e.target.value)}>
            <option value="">Personalizado / sem catálogo</option>
            {rows.Catalogo.map(x => <option key={x.id} value={x.id}>{x.nome_produto}</option>)}
          </select>
        </Field>
        <Field label="Vincular a ciclo ou projeto" hint="O vínculo leva o cliente e contrato para as contas a pagar.">
          <select className={control} value={selectedContext} disabled={!editingAllowed} onChange={e => updateContext(e.target.value)}>
            <option value="">Sem vínculo (serviço avulso)</option>
            <optgroup label="Ciclos">{rows.CicloMensal.map(x => <option key={x.id} value={`ciclo:${x.id}`}>{cyclePeriodDisplay(x, {}, "numeric") || x.nome_ciclo || "Ciclo"}</option>)}</optgroup>
            <optgroup label="Projetos">{rows.Projeto.map(x => <option key={x.id} value={`projeto:${x.id}`}>{x.nome_projeto || "Projeto"}</option>)}</optgroup>
          </select>
        </Field>
        <Field label="Cliente">
          <select className={control} value={form.cliente_id} disabled={!editingAllowed || Boolean(selectedContext)} onChange={e => {
            setForm(c => ({ ...c, cliente_id: e.target.value, contrato_id: "" }));
          }}>
            <option value="">Nenhum cliente</option>
            {rows.Cliente.map(x => <option key={x.id} value={x.id}>{x.nome_fantasia || x.nome || "Cliente"}</option>)}
          </select>
        </Field>
        <Field label="Contrato">
          <select className={control} value={form.contrato_id} disabled={!editingAllowed || Boolean(selectedContext)} onChange={e => {
            const contract = rows.Contrato.find(x => x.id === e.target.value);
            setForm(c => ({ ...c, contrato_id: e.target.value, ...(contract ? { cliente_id: contract.cliente_id } : {}) }));
          }}>
            <option value="">Sem contrato</option>
            {rows.Contrato.filter(x => !form.cliente_id || x.cliente_id === form.cliente_id).map(x => <option key={x.id} value={x.id}>{x.nome_contrato || x.codigo_contrato || "Contrato"}</option>)}
          </select>
        </Field>
        <Field label="Vencimento das despesas">
          <input type="date" className={control} value={form.data_vencimento} disabled={!editingAllowed} onChange={e => set("data_vencimento", e.target.value)} />
        </Field>
      </div>
    </section>

    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-bold">Base de cálculo</h2><p className="mt-1 text-xs text-muted-foreground">Todos os percentuais são calculados diretamente sobre o valor bruto do contrato.</p></div>
        <div className="inline-flex items-center gap-1 text-xs text-muted-foreground"><CircleHelp className="h-4 w-4" /> Imposto calculado sobre o bruto</div>
      </div>
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-3">
        {[
          ["Valor bruto (R$)", "valor_bruto", "0.01"],
          ["Reserva (%)", "reserva_percentual", "0.1"],
          ["Imposto (%)", "aliquota_imposto", "0.1"],
        ].map(([label, key, step]) => <Field key={key} label={label}>
          {key === "valor_bruto" ? (
            <input type="number" inputMode="decimal" min="0" step={step} className={control}
              value={form[key]} disabled={!editingAllowed} onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => set(key, event.target.value === "" ? "" : Number(event.target.value))} />
          ) : (
            <PercentInput label={label} value={form[key]} disabled={!editingAllowed}
              onChange={(value) => set(key, value)} />
          )}
        </Field>)}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <CurrencyMetric title="Bruto" value={total.bruto} />
        <CurrencyMetric title="Reserva financeira" value={total.reserva} hint={`${form.reserva_percentual}% do bruto`} />
        <CurrencyMetric title="Impostos" value={total.imposto} />
        <CurrencyMetric title="Base da equipe (bruto)" value={total.base_operacional} tone="accent" />
        <CurrencyMetric title="Equipe" value={total.equipe} />
      </div>
    </section>

    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="font-bold">Profissionais e participações</h2><p className="mt-1 text-xs text-muted-foreground">Cada função remunerada gera uma conta a pagar. O mesmo profissional pode assumir mais de uma função.</p></div>
        <button type="button" disabled={!editingAllowed} onClick={() => setForm(c => ({ ...c, linhas: [...c.linhas, { id: newId(), cargo: "Outro", percentual: 0, profissional: "" }] }))}
          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-next-pink/30 px-3 text-xs font-bold text-next-pink disabled:opacity-50"><Plus className="h-4 w-4" /> Função</button>
      </div>
      <Field label="Distribuição sugerida por tipo de serviço">
        <select className={control} disabled={!editingAllowed} value={preset} onChange={e => chooseTemplate(e.target.value)}>
          {Object.entries(SPLIT_PRESETS).map(([key, template]) => <option key={key} value={key}>{template.label}</option>)}
        </select>
      </Field>
      {staffUnavailable ? <p role="status" className="mt-3 text-xs text-amber-400">Equipe indisponível para seleção. Digite o favorecido manualmente.</p> : null}
      {staffReady && teamPayees.length === 0 ? <p role="status" className="mt-3 text-xs text-muted-foreground">Sem usuários ativos disponíveis. Você ainda pode digitar o favorecido.</p> : null}
      <div className="mt-4 space-y-2">
        {form.linhas.map((line, index) => {
          const value = total.linhas.find(x => x.id === line.id)?.valor ?? 0;
          const explicitMode = payeeModeByLine[line.id];
          const savedProfile = findUniqueSplitPayee(line.profissional, teamPayees);
          const explicitProfile = explicitMode?.startsWith("profile:")
            ? teamPayees.find((person) => `profile:${person.id}` === explicitMode)
            : null;
          const selectValue = staffReady && teamPayees.length > 0
            ? explicitMode === "manual" ? "manual"
              : explicitProfile ? explicitMode
                : savedProfile ? `profile:${savedProfile.id}`
                  : line.profissional ? "manual" : ""
            : "manual";
          const showManualInput = selectValue === "manual";
          return <div key={line.id} className="grid grid-cols-[minmax(0,1fr)_90px_32px] items-end gap-2 rounded-xl border border-border bg-secondary/15 p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_90px_110px_32px]">
            <div className="min-w-0"><span className={head}>Função {index + 1}</span>
              <input list="nextos-split-roles" className={control} value={line.cargo} maxLength={100} disabled={!editingAllowed} placeholder="Cargo / especialidade" onChange={e => updateLine(line.id, { cargo: e.target.value })} />
            </div>
            <div className="order-3 col-span-3 min-w-0 md:order-none md:col-span-1">
              <span className={head}>Profissional / favorecido</span>
              {staffReady && teamPayees.length > 0 ? (
                <select
                  className={control}
                  aria-label={`Selecionar favorecido da função ${index + 1}`}
                  value={selectValue}
                  disabled={!editingAllowed}
                  onChange={(event) => {
                    const choice = event.target.value;
                    if (choice === "manual") {
                      setPayeeModeByLine((current) => ({ ...current, [line.id]: "manual" }));
                      if (selectValue.startsWith("profile:")) updateLine(line.id, { profissional: "" });
                    } else if (choice.startsWith("profile:")) {
                      const profile = teamPayees.find((person) => `profile:${person.id}` === choice);
                      if (!profile) return;
                      setPayeeModeByLine((current) => ({ ...current, [line.id]: choice }));
                      updateLine(line.id, { profissional: profile.nome });
                    } else {
                      setPayeeModeByLine((current) => ({ ...current, [line.id]: "" }));
                      updateLine(line.id, { profissional: "" });
                    }
                  }}
                >
                  <option value="">Selecionar usuário</option>
                  {teamPayees.map((person) => (
                    <option key={person.id} value={`profile:${person.id}`}>{person.nome} · {person.label}</option>
                  ))}
                  <option value="manual">Digitar nome</option>
                </select>
              ) : null}
              {showManualInput ? (
                <input
                  className={control + (staffReady && teamPayees.length > 0 ? " mt-2" : "")}
                  aria-label={`Nome de quem receberá na função ${index + 1}`}
                  value={line.profissional || ""}
                  maxLength={180}
                  disabled={!editingAllowed}
                  placeholder="Nome de quem receberá"
                  onChange={(event) => {
                    setPayeeModeByLine((current) => ({ ...current, [line.id]: "manual" }));
                    updateLine(line.id, { profissional: event.target.value });
                  }}
                />
              ) : null}
            </div>
            <div className="min-w-0"><span className={head}>% do bruto</span>
              <PercentInput label={`Percentual da função ${index + 1}`} value={line.percentual}
                disabled={!editingAllowed} onChange={(value) => updateLine(line.id, { percentual: value })} />
            </div>
            <div className="order-4 col-span-3 text-sm font-bold tabular-nums text-next-cyan md:order-none md:col-span-1 md:text-right"><span className="mr-2 text-[10px] font-normal text-muted-foreground md:block">Recebe</span>{formatCurrencyBRL(value)}</div>
            <button type="button" title="Remover função" aria-label={`Remover ${line.cargo}`} disabled={!editingAllowed || form.linhas.length === 1}
              onClick={() => setForm(c => ({ ...c, linhas: c.linhas.filter(x => x.id !== line.id) }))}
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-red-400 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
          </div>;
        })}
        <datalist id="nextos-split-roles">{SPLIT_ROLES.map(role => <option key={role} value={role} />)}</datalist>
      </div>
      <div className="mt-3 flex flex-wrap justify-between gap-3 rounded-xl border border-border bg-secondary/30 px-4 py-3 text-sm">
        <span>Profissionais: <strong>{Number(total.percentual_equipes || 0).toLocaleString("pt-BR", {maximumFractionDigits:2})}%</strong></span>
        <span>Saldo não destinado: <strong>{(100 - Number(total.percentual_equipes || 0) - Number(form.reserva_percentual || 0) - Number(form.aliquota_imposto || 0)).toLocaleString("pt-BR", {maximumFractionDigits:2})}%</strong></span>
      </div>
    </section>

    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 className="font-bold">Resultado da simulação</h2>
      <p className="mt-1 text-xs text-muted-foreground">Distribuição do bruto entre impostos, reserva e profissionais. Custos gerais da empresa são controlados separadamente; o saldo não representa lucro líquido.</p>
      <div className="mt-4 grid gap-3 grid-cols-2 lg:grid-cols-4">
        <CurrencyMetric title="Saldo operacional Next" value={total.caixa_operacional} />
        <CurrencyMetric title="Saldo da reserva" value={total.caixa_reserva} tone={total.caixa_reserva < 0 ? "negative" : "normal"} />
        <CurrencyMetric title="Equipe a pagar" value={total.equipe} />
        <CurrencyMetric title="Caixa final estimado" value={total.caixa_total} tone={total.caixa_total < 0 ? "negative" : "positive"} />
      </div>
      {total.error ? <p role="alert" className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-3 text-sm text-amber-400">{total.error}</p> : null}
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">Imposto e reserva são estimativas e não criam contas automaticamente. Somente as funções remuneradas geram contas a pagar quando confirmadas. Ferramentas e despesas gerais ficam fora desta divisão.</p>
      <div className="mt-5 grid grid-cols-1 gap-2 min-[340px]:grid-cols-[minmax(0,0.36fr)_minmax(0,0.64fr)] sm:flex sm:flex-wrap sm:items-center">
        <button type="button" aria-label="Salvar simulação" onClick={() => void saveAndMaybeLaunch(false)}
          disabled={!editingAllowed || Boolean(total.error)}
          className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border px-2 text-xs font-bold disabled:opacity-40 sm:px-4 sm:text-sm">
          <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">{busy === "salvar" ? "Salvando..." : "Salvar"}</span>
          <span className="hidden sm:inline">{busy === "salvar" ? "Salvando..." : "Salvar simulação"}</span>
        </button>
        <button type="button" onClick={() => void saveAndMaybeLaunch(true)}
          disabled={!canWrite || Boolean(busy) || Boolean(total.error) || recordStatus === "lancada"}
          className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-next-pink px-2 text-xs font-bold text-white disabled:opacity-40 sm:px-4 sm:text-sm"
          title={recordStatus === "parcial" ? "Continuar contas pendentes" : "Salvar a simulação e gerar contas a pagar pendentes"}>
          <Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />
          {busy === "lancar" ? "Gerando..." : recordStatus === "parcial" ? "Retomar contas" : "Gerar conta a pagar"}
        </button>
        {recordStatus === "lancada" ? <span className="inline-flex items-center gap-1 text-xs font-medium text-green-400"><Check className="h-4 w-4" /> Despesas já geradas. Consulte Contas a pagar.</span> : null}
      </div>
    </section>

    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <button type="button" className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setShowHistory(!showHistory)}>
        <span className="inline-flex items-center gap-2 font-bold"><ClipboardList className="h-4 w-4 text-next-cyan" /> Simulações salvas ({rows.SimulacaoDivisao.length})</span>
        <ChevronDown className={`h-4 w-4 transition-transform ${showHistory ? "rotate-180" : ""}`} />
      </button>
      {showHistory ? <div className="mt-4 space-y-2">
        {!rows.SimulacaoDivisao.length ? <p className="text-sm text-muted-foreground">Nenhuma simulação salva ainda.</p> : null}
        {rows.SimulacaoDivisao.map(sim => <button type="button" key={sim.id} onClick={() => openSimulation(sim)}
          className="flex w-full items-center justify-between gap-3 rounded-xl border border-border p-3 text-left hover:border-next-cyan/30">
          <span className="min-w-0"><span className="block truncate text-sm font-semibold">{sim.titulo}</span><span className="mt-1 block text-[11px] text-muted-foreground">{sim.status === "lancada" ? "Contas geradas" : sim.status === "parcial" ? "Parcial" : "Rascunho"} · {sim.linhas?.length || 0} função(ões)</span></span>
          <span className="shrink-0 text-sm font-bold tabular-nums">{formatCurrencyBRL(sim.valor_bruto)}</span>
        </button>)}
      </div> : null}
    </section>
  </div>;
}
