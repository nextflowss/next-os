import { useEffect, useMemo, useState } from "react";
import { Check, Clipboard, Loader2, Mail, Pencil, Plus, RotateCcw, Search, ShieldBan, Trash2, UserX } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { appParams } from "@/lib/app-params";
import { accessService } from "@/services/access/access.service";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const ROLE_LABELS = { admin: "Admin", comercial: "Comercial", financeiro: "Financeiro", producao: "Produção" };
const MODULE_LABELS = {
  hoje: "Hoje", visao_geral: "Visão Geral", ciclos: "Ciclos", tarefas: "Tarefas",
  pecas: "Entregáveis", roteiros_ia: "Roteiros IA", clientes: "CRM", propostas_ia: "Propostas",
  contratos: "Contratos", financeiro: "Financeiro · Contas e relatórios", financeiro_caixa: "Financeiro · Caixa", projetos: "Projetos", central_ia_producao: "Nex · Produção",
  central_ia_comercial: "Nex · Comercial", catalogo: "Catálogo", trabalhos: "Portfólio",
  documentacao: "Documentação", configuracoes: "Configurações", usuarios: "Usuários",
};
const CATEGORY_LABELS = {
  gravacao: "Gravação", edicao: "Edição", trafego_pago: "Tráfego Pago", investidor: "Investidor",
  programacao: "Programação", estrategia_marketing: "Estratégia de Marketing",
};
function ResponsibilityDetails({ profile }) {
  const categories = profile.responsibilityCategories;
  const labels = Array.isArray(categories)
    ? [...new Set(categories)].filter((category) => typeof category === "string" && Object.hasOwn(CATEGORY_LABELS, category)).map((category) => CATEGORY_LABELS[category])
    : null;
  return <p className="mt-1 break-words text-xs text-muted-foreground">
    Responsabilidades cadastradas: {labels === null ? "não confirmadas" : labels.join(", ") || "nenhuma"}.
    {profile.status !== "ativo" && " Sem acesso ativo nesta empresa."}
  </p>;
}
const WHATSAPP_NOTIFICATION_LABELS = {
  tarefas: "Minhas tarefas",
  agenda: "Agenda e gravações",
  aprovacoes: "Aprovações e ajustes",
  entregaveis: "Entregáveis e publicações",
  financeiro: "Financeiro",
  contratos: "Contratos",
  ciclos: "Ciclos",
  projetos: "Projetos",
  comercial: "Comercial",
};
const WHATSAPP_NOTIFICATION_TYPES = Object.keys(WHATSAPP_NOTIFICATION_LABELS);
function emptyDraft(role = "producao", policy) {
  return {
    nome: "", email: "", papel: role,
    whatsapp_numero_autorizado: "", whatsapp_agente_habilitado: false,
    whatsapp_notificacoes_habilitadas: false, whatsapp_notificacoes_tipos: [],
    whatsapp_supervisor_geral: false,
    modulos_habilitados: [...(policy?.roleMaxModules?.[role] || [])],
    categorias_responsabilidade: [], observacoes: "",
  };
}

function CheckList({ values, options, labels, onChange, disabled = false }) {
  const selected = new Set(values || []);
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {options.map((value) => (
        <label key={value} className={`flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs ${disabled ? "opacity-60" : "cursor-pointer hover:border-next-pink/30"}`}>
          <input type="checkbox" checked={selected.has(value)} disabled={disabled}
            onChange={() => onChange(selected.has(value) ? [...selected].filter((item) => item !== value) : [...selected, value])} />
          {labels[value] || value}
        </label>
      ))}
    </div>
  );
}

function ProfileForm({ initial, policy, onCancel, onSave, saving, includeEmail = false }) {
  const [draft, setDraft] = useState(initial);
  const maximum = policy?.roleMaxModules?.[draft.papel] || [];
  const planCapabilities = new Set(policy?.planCapabilities || []);
  const whatsappAvailable = planCapabilities.has("whatsapp");
  const whatsappAgentAvailable = planCapabilities.has("whatsapp_agent");
  const setRole = (papel) => setDraft((current) => ({
    ...current,
    papel,
    whatsapp_supervisor_geral: papel === "admin" ? current.whatsapp_supervisor_geral === true : false,
    modulos_habilitados: [...(policy?.roleMaxModules?.[papel] || [])],
  }));
  return (
    <div className="os-config-card space-y-4 rounded-2xl border border-next-pink/20 bg-next-pink/5 p-4">
      <div className="grid gap-3 lg:grid-cols-4">
        <input value={draft.nome} onChange={(event) => setDraft({ ...draft, nome: event.target.value })} placeholder="Nome" className="rounded-xl border border-border bg-background px-3 py-2 text-sm" />
        {includeEmail ? <input type="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} placeholder="E-mail" className="rounded-xl border border-border bg-background px-3 py-2 text-sm" /> : null}
        {whatsappAvailable ? <input type="tel" value={draft.whatsapp_numero_autorizado || ""} onChange={(event) => setDraft({ ...draft, whatsapp_numero_autorizado: event.target.value })} placeholder="WhatsApp autorizado" className="rounded-xl border border-border bg-background px-3 py-2 text-sm" /> : null}
        <select value={draft.papel} onChange={(event) => setRole(event.target.value)} className="rounded-xl border border-border bg-background px-3 py-2 text-sm">
          {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {whatsappAvailable ? (
        <div className="grid gap-3 md:grid-cols-2">
          {whatsappAgentAvailable ? (
            <label className="flex items-start gap-3 rounded-xl border border-border bg-background/40 p-3 text-sm">
              <input type="checkbox" className="mt-0.5" checked={draft.whatsapp_agente_habilitado === true} onChange={(event) => setDraft({ ...draft, whatsapp_agente_habilitado: event.target.checked })} />
              <span><strong className="block text-foreground">Autorizar agente no WhatsApp</strong><span className="mt-0.5 block text-xs text-muted-foreground">Permite conversar com o Nex usando as permissões deste usuário.</span></span>
            </label>
          ) : null}
          <label className="flex items-start gap-3 rounded-xl border border-border bg-background/40 p-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={draft.whatsapp_notificacoes_habilitadas === true}
              onChange={(event) => setDraft((current) => ({
                ...current,
                whatsapp_notificacoes_habilitadas: event.target.checked,
                whatsapp_notificacoes_tipos: event.target.checked
                  ? (current.whatsapp_notificacoes_tipos?.length ? current.whatsapp_notificacoes_tipos : [...WHATSAPP_NOTIFICATION_TYPES])
                  : current.whatsapp_notificacoes_tipos,
              }))}
            />
            <span><strong className="block text-foreground">Receber notificações no WhatsApp</strong><span className="mt-0.5 block text-xs text-muted-foreground">Envia alertas operacionais para este número.</span></span>
          </label>
        </div>
      ) : null}
      {whatsappAvailable && draft.whatsapp_notificacoes_habilitadas && draft.papel === "admin" ? (
        <label className="flex items-start gap-3 rounded-xl border border-next-pink/20 bg-next-pink/5 p-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={draft.whatsapp_supervisor_geral === true}
            onChange={(event) => setDraft({ ...draft, whatsapp_supervisor_geral: event.target.checked })}
          />
          <span>
            <strong className="block text-foreground">Supervisor geral de notificações</strong>
            <span className="mt-0.5 block text-xs text-muted-foreground">Recebe todas as notificações internas da empresa, mesmo sem estar atribuído à tarefa. Use para o gestor que supervisiona toda a operação.</span>
          </span>
        </label>
      ) : null}
      {whatsappAvailable && draft.whatsapp_notificacoes_habilitadas && draft.papel !== "admin" ? (
        <div>
          <p className="mb-2 text-xs font-semibold text-muted-foreground">Notificações recebidas no WhatsApp</p>
          <CheckList
            values={draft.whatsapp_notificacoes_tipos || []}
            options={WHATSAPP_NOTIFICATION_TYPES}
            labels={WHATSAPP_NOTIFICATION_LABELS}
            onChange={(values) => setDraft({ ...draft, whatsapp_notificacoes_tipos: values })}
          />
        </div>
      ) : null}
      {whatsappAvailable && draft.whatsapp_notificacoes_habilitadas && draft.papel === "admin" ? (
        <p className="text-xs text-muted-foreground">
          {draft.whatsapp_supervisor_geral
            ? "Como supervisor geral, este usuário recebe todas as notificações internas da empresa."
            : "Admin técnico: não recebe notificações operacionais. Ative Supervisor geral apenas para o gestor que deve acompanhar toda a operação."}
        </p>
      ) : null}
      <div>
        <p className="mb-2 text-xs font-semibold text-muted-foreground">Módulos habilitados (nunca ampliam o limite do papel)</p>
        <CheckList values={draft.modulos_habilitados} options={maximum} labels={MODULE_LABELS}
          disabled={draft.papel === "admin"} onChange={(values) => setDraft({ ...draft, modulos_habilitados: values })} />
      </div>
      <div>
        <p className="mb-2 text-xs font-semibold text-muted-foreground">Categorias de responsabilidade</p>
        <CheckList values={draft.categorias_responsabilidade} options={policy?.categories || []} labels={CATEGORY_LABELS}
          onChange={(values) => setDraft({ ...draft, categorias_responsabilidade: values })} />
      </div>
      <textarea value={draft.observacoes} onChange={(event) => setDraft({ ...draft, observacoes: event.target.value })} placeholder="Observações" className="min-h-20 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
      <div className="flex justify-end gap-2">
        {onCancel ? <button type="button" onClick={onCancel} className="rounded-xl border border-border px-4 py-2 text-sm">Cancelar</button> : null}
        <button type="button" disabled={saving} onClick={() => onSave({ ...draft, whatsapp_notificacoes_tipos: (draft.whatsapp_notificacoes_tipos || []).filter((item) => WHATSAPP_NOTIFICATION_TYPES.includes(item)) })} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Salvar
        </button>
      </div>
    </div>
  );
}

export default function UsuariosAcessosPanel() {
  const { empresaId } = useAuth();
  return <CompanyUsers key={empresaId || "without-company"} />;
}

function CompanyUsers() {
  const { nativeAdmin, nativeCapabilities, refreshAccess } = useAuth();
  const readOnly = appParams.nativeSession === true;
  const [profiles, setProfiles] = useState([]);
  const [policy, setPolicy] = useState(null);
  const [staffCapacity, setStaffCapacity] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);
  const [confirmationText, setConfirmationText] = useState("");
  const [displayEdit, setDisplayEdit] = useState(null);

  const load = async () => {
    if (!profiles.length) setLoading(true);
    setLoadError("");
    try {
      const result = await accessService.listProfiles();
      if (!Array.isArray(result?.profiles)) throw new Error("A lista de acessos não pôde ser confirmada.");
      setProfiles(result.profiles);
      setPolicy(result?.policy || null);
      setStaffCapacity(readOnly ? result?.staffCapacity || null : null);
    } catch (error) {
      setProfiles([]);
      setPolicy(null);
      setStaffCapacity(null);
      setLoadError("Não foi possível carregar os usuários desta empresa.");
      toast.error(error?.message || "Não foi possível listar os acessos.");
    }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return profiles.filter((profile) => profile.arquivado !== true && (!term || `${profile.nome} ${profile.email_normalizado} ${profile.whatsapp_numero_autorizado || ""}`.toLowerCase().includes(term)));
  }, [profiles, search]);
  const validProfiles = profiles.filter((item) => item.arquivado !== true);
  const activeCount = validProfiles.filter((item) => item.status === "ativo").length;
  const inviteCount = validProfiles.filter((item) => item.status === "convidado").length;

  const run = async (work, success) => {
    setSaving(true);
    try {
      await work();
      toast.success(success);
      void load();
      void refreshAccess();
    } catch (error) {
      toast.error(error?.message || "Não foi possível concluir a operação.");
    } finally {
      setSaving(false);
    }
  };

  const create = (draft) => {
    const email = String(draft.email || "").trim().toLowerCase();
    const previous = profiles.find((item) => item.arquivado !== true && String(item.email_normalizado || "").trim().toLowerCase() === email);
    if (previous) {
      toast.error(previous.status === "revogado"
        ? "Este e-mail já tem um perfil revogado. Reative o perfil existente em vez de criar outro."
        : "Este e-mail já possui uma autorização. Edite o usuário existente.");
      setSearch(email);
      setCreating(false);
      return;
    }
    return run(async () => {
      await accessService.createProfile({ ...draft, email });
      setCreating(false);
    }, "Usuário adicionado à empresa. Agora envie o convite de acesso.");
  };

  const update = (draft) => run(async () => {
    await accessService.updateProfile(editing.id, draft);
    setEditing(null);
  }, "Perfil atualizado.");

  const saveDisplayName = async (event) => {
    event.preventDefault();
    if (!displayEdit || saving || !displayEdit.displayName.trim()) return;
    setSaving(true);
    try {
      const result = await accessService.setDisplayName(displayEdit.id, displayEdit.displayName, displayEdit.revision);
      if (result?.profileId !== displayEdit.id || result?.displayNameRevision !== displayEdit.revision + 1) {
        throw new Error("A alteração não foi confirmada.");
      }
      setDisplayEdit(null);
      await load();
      toast.success("Nome de exibição atualizado.");
    } catch (error) {
      if (error?.status === 409) {
        setDisplayEdit(null);
        await load();
        toast.error("O perfil mudou. Abra novamente a edição.");
      } else {
        toast.error(error?.message || "Não foi possível salvar o nome de exibição.");
      }
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = (operation, id, message) => run(() => accessService.changeStatus(operation, id), message);
  const requestAction = (type, profile) => {
    setConfirmationText("");
    setPendingAction({ type, profile });
  };
  const confirmPendingAction = async () => {
    if (!pendingAction) return;
    const { type, profile } = pendingAction;
    setPendingAction(null);
    if (type === "remove_native") {
      await run(() => accessService.removeNativeUser(profile.id, confirmationText), "Conta nativa removida.");
      return;
    }
    const messages = { suspend: "Acesso suspenso.", revoke: "Acesso revogado." };
    await run(() => accessService.changeStatus(type, profile.id), messages[type]);
  };
  const invite = async (profile, retry = false) => {
    setSaving(true);
    try {
      const result = retry
        ? await accessService.retryNativeInvite(profile.id)
        : await accessService.inviteNativeUser(profile.id);
      if (result?.nativeAccountExists) {
        toast.success("A conta Base44 já existe. O acesso do Next OS foi vinculado ao usuário.");
      } else if (result?.invited && retry) {
        toast.success("Reenvio do convite solicitado à Base44. A entrega do e-mail depende do provedor.");
      } else if (result?.invited) {
        toast.success("Solicitação de convite aceita pela Base44. A entrega do e-mail depende do provedor.");
      } else {
        toast.success("Já existe uma solicitação de convite registrada para este usuário.");
      }
      void load();
      void refreshAccess();
    } catch (error) {
      toast.error(error?.message || "Não foi possível solicitar o convite Base44.");
    } finally {
      setSaving(false);
    }
  };

  const reactivate = async (profile) => {
    setSaving(true);
    try {
      const result = await accessService.changeStatus("reactivate", profile.id);
      if (result?.profile?.status === "convidado") {
        toast.success("Perfil voltou para convidado porque ainda não há conta Base44 vinculada.");
      } else {
        toast.success(profile.status === "convidado" ? "Acesso ativado." : "Acesso reativado.");
      }
      void load();
      void refreshAccess();
    } catch (error) {
      toast.error(error?.message || "Não foi possível reativar o acesso.");
    } finally {
      setSaving(false);
    }
  };

  const commercialLimit = staffCapacity?.commercialLimit;
  const configuredLimit = staffCapacity?.configuredLimit;
  const hasCommercialLimit = Number.isSafeInteger(commercialLimit) && commercialLimit > 0;
  const hasConfiguredLimit = Number.isSafeInteger(configuredLimit) && configuredLimit > 0;
  const removalConfirmation = pendingAction?.type === "remove_native"
    ? `REMOVER ${pendingAction.profile.email_normalizado}`
    : "";

  return (
    <div className="os-page space-y-6">
      <div className="os-page-header flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-black">Usuários e acessos</h1><p className="mt-1 text-sm text-muted-foreground">Gerencie quem pode acessar a empresa.</p></div>
        {!readOnly && <button type="button" disabled={loading || saving || !policy} onClick={() => setCreating(true)} className="flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Plus className="h-4 w-4" /> Nova autorização</button>}
      </div>

      {readOnly ? <p className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">Você está vendo os acessos da empresa selecionada. Alterar o nome de exibição, quando disponível, não muda permissões nem envia convites.</p> : <details className="rounded-xl border border-border bg-card p-3 text-sm">
        <summary className="min-h-9 cursor-pointer font-semibold text-foreground">Regras de acesso e reativação</summary>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Cada e-mail tem um perfil de acesso por empresa. Para perfis revogados, use Reativar; não crie um segundo cadastro. Perfis históricos arquivados não aparecem na lista e não podem ser reativados. A remoção definitiva da conta Base44 continua reservada ao administrador nativo autorizado.</p>
      </details>}

      {readOnly && !loading && !loadError && staffCapacity && (hasCommercialLimit || hasConfiguredLimit) ? (
        <div className="rounded-xl border border-border bg-card p-3 text-sm" aria-label="Limites de usuários internos">
          {hasCommercialLimit ? <p>Limite da oferta atual: <strong>{commercialLimit}</strong> usuários internos.</p> : null}
          <p className="text-muted-foreground">{hasConfiguredLimit ? <>Limite cadastrado nesta empresa: <strong>{configuredLimit}</strong> usuários internos.</> : "Limite cadastrado nesta empresa: não confirmado."}</p>
          <p className="mt-1 text-xs text-muted-foreground">Clientes do portal não são usuários internos. Os limites não habilitam convites nesta tela.</p>
        </div>
      ) : null}

      <AlertDialog open={Boolean(pendingAction)} onOpenChange={(open) => { if (!open) setPendingAction(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingAction?.type === "remove_native" ? "Remover conta nativa" : pendingAction?.type === "revoke" ? "Revogar acesso" : "Suspender acesso"}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingAction?.type === "remove_native"
                ? "Esta opera\u00e7\u00e3o exclui a conta nativa Base44 e s\u00f3 \u00e9 permitida depois da revoga\u00e7\u00e3o no Next OS."
                : `Confirme a altera\u00e7\u00e3o do acesso de ${pendingAction?.profile?.nome || "este usu\u00e1rio"}.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingAction?.type === "remove_native" ? (
            <label className="text-sm">
              <span className="mb-2 block text-muted-foreground">Digite <strong className="text-foreground">{removalConfirmation}</strong></span>
              <input autoFocus value={confirmationText} onChange={(event) => setConfirmationText(event.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2" />
            </label>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={saving || (pendingAction?.type === "remove_native" && confirmationText !== removalConfirmation)} onClick={() => void confirmPendingAction()} className="bg-red-600 text-white hover:bg-red-700">
              Confirmar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {creating && policy ? <ProfileForm initial={emptyDraft("producao", policy)} policy={policy} includeEmail onCancel={() => setCreating(false)} onSave={create} saving={saving} /> : null}

      {!loading && !loadError && <div className="flex flex-wrap gap-2 text-xs text-muted-foreground" aria-label="Resumo de usuários"><span className="rounded-lg border border-border bg-card px-3 py-2">{validProfiles.length} perfil(is)</span><span className="rounded-lg border border-border bg-card px-3 py-2">{activeCount} ativo(s)</span><span className="rounded-lg border border-border bg-card px-3 py-2">{readOnly ? `${validProfiles.filter((item) => item.status === "pendente_ativacao").length} aguardando ativação` : `${inviteCount} convite(s) pendente(s)`}</span></div>}
      <div className="relative max-w-lg"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar..." type="search" aria-label="Buscar usuários por nome ou e-mail" className="w-full rounded-xl border border-border bg-card py-2 pl-10 pr-3 text-sm" /></div>

      {loadError ? <div role="alert" className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm"><p>{loadError}</p><button type="button" onClick={() => void load()} className="rounded-lg border border-border px-3 py-2">Tentar novamente</button></div> : loading && profiles.length === 0 ? <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando acessos...</div> : (
        <div className="space-y-3">
          {filtered.map((profile) => editing?.id === profile.id && policy ? (
            <ProfileForm key={profile.id} initial={{ ...profile }} policy={policy} onCancel={() => setEditing(null)} onSave={update} saving={saving} />
          ) : (
            <div key={profile.id} className="os-user-card min-w-0 rounded-xl border border-border bg-card p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0"><p className="break-words font-semibold">{profile.nome}</p><p className="break-all text-xs text-muted-foreground">{profile.email_normalizado}</p>{profile.whatsapp_numero_autorizado ? <p className="mt-1 text-xs text-muted-foreground">WhatsApp: {profile.whatsapp_numero_autorizado} · {profile.whatsapp_agente_habilitado ? "Nex autorizado" : "Nex bloqueado"} · {profile.whatsapp_notificacoes_habilitadas ? "notificações ativas" : "notificações desativadas"}{profile.whatsapp_supervisor_geral ? " · supervisor geral" : ""}</p> : null}<p className="mt-2 text-xs"><span className="rounded-full bg-secondary px-2 py-1">{ROLE_LABELS[profile.papel]}</span> <span className="rounded-full bg-secondary px-2 py-1">{profile.status === "pendente_ativacao" ? "Aguardando ativação" : profile.status}</span></p></div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" onClick={() => navigator.clipboard.writeText(profile.email_normalizado).then(() => toast.success("E-mail copiado."))} className="rounded-lg border border-border p-2" title="Copiar e-mail"><Clipboard className="h-4 w-4" /></button>
                  {readOnly && Number.isInteger(profile.displayNameRevision) && profile.displayNameRevision >= 0 && profile.displayNameRevision < 2147483647 && profile.status === "ativo" && profile.papel !== "admin" && (
                    <button type="button" disabled={saving} onClick={() => setDisplayEdit({ id: profile.id, displayName: profile.nome || "", revision: profile.displayNameRevision })} className="rounded-lg border border-border p-2 text-xs">
                      Editar nome de exibição
                    </button>
                  )}
                  {!readOnly && <><button type="button" onClick={() => setEditing(profile)} className="rounded-lg border border-border p-2" title="Editar"><Pencil className="h-4 w-4" /></button>
                  {profile.status === "convidado" && !profile.nativeAccount && nativeCapabilities.invite && !profile.convite_nativo_enviado_em ? <button type="button" onClick={() => invite(profile)} className="flex items-center gap-1 rounded-lg border border-next-pink/30 px-3 py-2 text-xs text-next-pink"><Mail className="h-4 w-4" /> Convidar</button> : null}
                  {profile.status === "convidado" && !profile.nativeAccount && profile.convite_nativo_enviado_em ? <span className="flex items-center gap-1 rounded-lg border border-green-500/20 bg-green-500/5 px-3 py-2 text-xs font-medium text-green-400" title={`Convite solicitado em ${new Date(profile.convite_nativo_enviado_em).toLocaleString("pt-BR")}. O Next OS registra a solicitação aceita pela Base44; isso não confirma a entrega na caixa de entrada.`}><Check className="h-4 w-4" /> Convite enviado</span> : null}
                  {profile.status === "convidado" && !profile.nativeAccount && profile.convite_nativo_enviado_em && nativeCapabilities.resend ? <button type="button" disabled={saving} onClick={() => invite(profile, true)} className="flex items-center gap-1 rounded-lg border border-next-pink/30 px-3 py-2 text-xs text-next-pink hover:bg-next-pink/5 disabled:opacity-50" title="Solicitar novamente o envio do convite pela Base44"><RotateCcw className="h-4 w-4" /> Reenviar convite</button> : null}
                  {profile.nativeAccount ? <span className="flex items-center gap-1 rounded-lg border border-green-500/20 bg-green-500/5 px-3 py-2 text-xs font-medium text-green-400"><Check className="h-4 w-4" /> Conta vinculada</span> : null}
                  {profile.status === "ativo" && !profile.nativeAccount ? <span className="rounded-lg border border-amber-500/30 px-3 py-2 text-xs text-amber-300">Vínculo nativo pendente</span> : null}
                  {profile.status === "convidado" && profile.nativeAccount ? <button type="button" disabled={saving} onClick={() => reactivate(profile)} className="rounded-lg border border-green-500/30 px-3 py-2 text-xs text-green-400 disabled:opacity-50" title="Ativar acesso">Ativar acesso</button> : null}
                  {profile.status === "ativo" ? <button type="button" onClick={() => requestAction("suspend", profile)} className="rounded-lg border border-amber-500/30 p-2 text-amber-400" title="Suspender"><ShieldBan className="h-4 w-4" /></button> : null}
                  {["suspenso", "revogado"].includes(profile.status) ? <button type="button" onClick={() => reactivate(profile)} className="rounded-lg border border-green-500/30 p-2 text-green-400" title="Reativar"><RotateCcw className="h-4 w-4" /></button> : null}
                  {profile.status !== "revogado" ? <button type="button" onClick={() => requestAction("revoke", profile)} className="rounded-lg border border-red-500/30 p-2 text-red-400" title="Revogar"><UserX className="h-4 w-4" /></button> : null}
                  {profile.status === "revogado" && profile.nativeAccount && nativeAdmin && nativeCapabilities.removal ? <button type="button" onClick={() => requestAction("remove_native", profile)} className="rounded-lg border border-red-500/30 p-2 text-red-400" title="Remover conta nativa"><Trash2 className="h-4 w-4" /></button> : null}</>}
                </div>
              </div>
              {profile.nativeAccount?.role === "admin" && ["suspenso", "revogado"].includes(profile.status) ? <p className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">{"A conta ainda \u00e9 administradora nativa da Base44, embora o acesso ao Next OS esteja "}{profile.status}.</p> : null}
              <p className="mt-3 text-xs text-muted-foreground">Módulos efetivos: {(profile.effectiveModules || []).map((item) => MODULE_LABELS[item] || item).join(", ") || "nenhum"}</p>
              {readOnly && <ResponsibilityDetails profile={profile} />}
              {readOnly && displayEdit?.id === profile.id && (
                <form onSubmit={saveDisplayName} className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1 text-xs font-semibold">
                    Nome de exibição
                    <input required maxLength={120} disabled={saving} value={displayEdit.displayName}
                      onChange={(event) => setDisplayEdit({ ...displayEdit, displayName: event.target.value })}
                      className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-sm" />
                  </label>
                  <button type="button" disabled={saving} onClick={() => setDisplayEdit(null)} className="rounded-lg border border-border px-3 py-2 text-sm">Cancelar</button>
                  <button type="submit" disabled={saving || !displayEdit.displayName.trim()} className="rounded-lg bg-next-pink px-3 py-2 text-sm font-semibold text-white">
                    {saving ? "Confirmando..." : "Salvar nome"}
                  </button>
                </form>
              )}
              {!readOnly && <p className="mt-1 text-xs text-muted-foreground">Último acesso: {profile.ultimo_acesso_em ? new Date(profile.ultimo_acesso_em).toLocaleString("pt-BR") : "ainda não acessou"}</p>}
            </div>
          ))}
        </div>
      )}

    </div>
  );
}
