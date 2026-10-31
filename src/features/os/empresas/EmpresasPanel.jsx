import { useEffect, useMemo, useState } from "react";
import { Building2, Check, Loader2, Plus, Power, Search } from "lucide-react";
import { toast } from "sonner";
import { tenantService } from "@/services/tenants/tenant.service";

const PLANS = [
  { value: "start", label: "Start", users: 2, credits: 600, summary: "Operação + Roteiros/Propostas IA + contas a receber/pagar. Sem Caixa completo e Central IA." },
  { value: "business", label: "Business", users: 5, credits: 1_500, summary: "Tudo do Start + Caixa completo, DRE/rentabilidade, Central IA e MCP." },
  { value: "pro", label: "Pro", users: 15, credits: 5_000, summary: "Tudo do Business + mais equipe, IA e capacidade para automações avançadas." },
  { value: "pro_max", label: "Pro Max", users: 30, credits: 10_000, summary: "Maior capacidade do Next OS para equipes amplas e uso intenso de IA." },
];

function userLimitLabel(plan) {
  return plan ? `até ${plan.users} usuários` : "limite não identificado";
}

function emptyForm() {
  return { nome: "", adminNome: "", adminEmail: "", plano: "business", copiarCatalogo: true };
}

export default function EmpresasPanel() {
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(emptyForm());

  const load = async () => {
    if (!companies.length) setLoading(true);
    try {
      const result = await tenantService.list();
      setCompanies(result?.companies || []);
    } catch (error) {
      toast.error(error?.message || "Não foi possível carregar as empresas.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return companies.filter((item) => !term || `${item.nome} ${item.slug} ${item.plano}`.toLowerCase().includes(term));
  }, [companies, search]);

  const create = async () => {
    setSaving(true);
    try {
      const result = await tenantService.create(form);
      for (const warning of result?.warnings || []) toast.warning(warning);
      toast.success("Empresa criada no Next OS.");
      setForm(emptyForm());
      setCreating(false);
      void load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível criar a empresa.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (company) => {
    const previous = companies;
    const nextStatus = company.status === "ativa" ? "suspensa" : "ativa";
    setSaving(true);
    setCompanies((current) => current.map((item) => item.id === company.id ? { ...item, status: nextStatus } : item));
    try {
      if (company.status === "ativa") await tenantService.suspend(company.id);
      else await tenantService.reactivate(company.id);
      toast.success(company.status === "ativa" ? "Empresa suspensa." : "Empresa reativada.");
      void load();
    } catch (error) {
      setCompanies(previous);
      toast.error(error?.message || "Não foi possível alterar a empresa.");
    } finally {
      setSaving(false);
    }
  };

  const changePlan = async (company, plano) => {
    if (!plano || plano === company.plano) return;
    const previous = companies;
    setSaving(true);
    setCompanies((current) => current.map((item) => item.id === company.id ? { ...item, plano } : item));
    try {
      await tenantService.updatePlan(company.id, plano);
      toast.success("Plano da empresa atualizado.");
      void load();
    } catch (error) {
      setCompanies(previous);
      toast.error(error?.message || "Não foi possível alterar o plano.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="os-page space-y-6">
      <div className="os-page-header flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">Empresas</h1>
          <p className="mt-1 text-sm text-muted-foreground">Workspaces independentes que usam a mesma instalação do Next OS.</p>
        </div>
        <button type="button" onClick={() => setCreating((value) => !value)} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-semibold text-white">
          <Plus className="h-4 w-4" /> Nova empresa
        </button>
      </div>

      {creating ? (
        <div className="os-config-card rounded-2xl border border-next-pink/20 bg-next-pink/5 p-5">
          <h2 className="font-bold">Criar workspace</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="text-xs text-muted-foreground">Empresa<input value={form.nome} onChange={(event) => setForm({ ...form, nome: event.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground" placeholder="Nome da empresa" /></label>
            <label className="text-xs text-muted-foreground">Plano<select value={form.plano} onChange={(event) => setForm({ ...form, plano: event.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground">{PLANS.map((plan) => <option key={plan.value} value={plan.value}>{plan.label} · {userLimitLabel(plan)}</option>)}</select><span className="mt-1 block text-[11px] text-muted-foreground">{PLANS.find((plan) => plan.value === form.plano)?.summary}</span></label>
            <label className="text-xs text-muted-foreground">Administrador<input value={form.adminNome} onChange={(event) => setForm({ ...form, adminNome: event.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground" placeholder="Nome do responsável" /></label>
            <label className="text-xs text-muted-foreground">E-mail do administrador<input type="email" value={form.adminEmail} onChange={(event) => setForm({ ...form, adminEmail: event.target.value })} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground" placeholder="admin@empresa.com" /></label>
            <div className="rounded-xl border border-border bg-background px-3 py-2.5 text-xs text-muted-foreground"><span className="block">Limite do plano</span><strong className="mt-1 block text-sm text-foreground">{userLimitLabel(PLANS.find((plan) => plan.value === form.plano))}</strong></div>
            <label className="flex items-center gap-2 self-end rounded-xl border border-border bg-background px-3 py-2.5 text-sm"><input type="checkbox" checked={form.copiarCatalogo} onChange={(event) => setForm({ ...form, copiarCatalogo: event.target.checked })} /> Copiar catálogo-base da plataforma</label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setCreating(false)} className="rounded-xl border border-border px-4 py-2 text-sm">Cancelar</button>
            <button type="button" disabled={saving || !form.nome.trim() || !form.adminEmail.trim()} onClick={() => void create()} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Criar empresa</button>
          </div>
        </div>
      ) : null}

      <div className="relative max-w-lg"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar empresa" className="w-full rounded-xl border border-border bg-card py-2 pl-10 pr-3 text-sm" /></div>

      {loading && companies.length === 0 ? <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando empresas...</div> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {filtered.map((company) => (
            <article key={company.id} className="os-company-card rounded-2xl border border-border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-next-pink/10"><Building2 className="h-5 w-5 text-next-pink" /></div>
                  <div className="min-w-0"><h2 className="truncate font-bold">{company.nome}</h2><p className="mt-0.5 text-xs text-muted-foreground">{company.slug}</p></div>
                </div>
                <span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${company.status === "ativa" ? "border-next-cyan/20 bg-next-cyan/10 text-next-cyan" : "border-amber-400/20 bg-amber-400/10 text-amber-300"}`}>{company.status}</span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-xl border border-border bg-background/40 p-3"><p className="text-muted-foreground">Plano</p><p className="mt-1 font-bold capitalize">{company.plano}</p></div>
                <div className="rounded-xl border border-border bg-background/40 p-3"><p className="text-muted-foreground">Usuários</p><p className="mt-1 font-bold">{`${company.usuarios_total}/${company.limite_usuarios || "—"}`}</p></div>
                <div className="rounded-xl border border-border bg-background/40 p-3"><p className="text-muted-foreground">Ativos</p><p className="mt-1 font-bold">{company.usuarios_ativos}</p></div>
              </div>
              {!company.is_plataforma ? <div className="mt-4 flex flex-wrap items-center justify-end gap-2"><select disabled={saving} value={company.plano} onChange={(event) => void changePlan(company, event.target.value)} className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold"><option value="start">Start</option><option value="business">Business</option><option value="pro">Pro</option><option value="pro_max">Pro Max</option></select><button type="button" disabled={saving} onClick={() => void changeStatus(company)} className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground disabled:opacity-50"><Power className="h-3.5 w-3.5" /> {company.status === "ativa" ? "Suspender" : "Reativar"}</button></div> : <p className="mt-4 text-xs font-semibold text-next-pink">Workspace principal da plataforma</p>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
