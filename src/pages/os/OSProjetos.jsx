// @ts-nocheck
import { ListToolbar } from "@/components/os/ListToolbar";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Archive, Briefcase, DollarSign, FileCheck2, FolderOpen, Layers3, ListChecks, Pencil, Plus, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { appParams } from "@/lib/app-params";
import { authorizedDataService } from "@/services/access/access.service";
import { ResponsibleStatus, ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { useResponsibleDirectory } from "@/hooks/next-os/useNextOS";
import { responsibleIdentity } from "@/lib/responsible-users";
import { formatCurrencyBRL, syncFinancialRecord } from "@/lib/nextos";
import { criarRegistroFinanceiro } from "@/commands/financeiro/financeiro.commands";
import { unwrapCommandResult } from "@/services/core/command-result";
import { formatDateBR } from "@/lib/date-format";
import { localDateKey } from "@/features/os/dashboard/production-dashboard";
import { driveService } from "@/services/drive/drive.service";
import { CompactActionsMenu } from "@/components/os/CompactActionsMenu";
import { FilterDisclosure } from "@/components/os/FilterDisclosure";
import { createProjectSaveAttempt } from "@/features/os/projetos/project-save-attempt";
import { ProjectLifecycleDialog } from "@/features/os/projetos/ProjectLifecycleDialog";
import { ProjectStructureDialog } from "@/features/os/projetos/ProjectStructureDialog";
import { PortalShareDialog } from "@/features/os/ciclos/PortalShareDialog";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";
import { publicUrl } from "@/lib/public-origin";
import { portalShareErrorMessage } from "@/features/os/ciclos/portalShareNavigation";
import { getOperationalAccessScope, upsertConfirmedRecords } from "@/services/access/operational-cache";
import { getCurrentAccessProfile, getSelectedNextOSEmpresaId } from "@/security/access-session";

const STATUS = ["planejamento", "agendado", "em_andamento", "aprovacao", "concluido", "cancelado"];
const PROJECT_HEALTH = {
  atrasado: { label: "Atrasado", badge: "border-red-500/30 bg-red-500/10 text-red-400", card: "border-red-500/50" },
  critico: { label: "Crítico", badge: "border-orange-500/30 bg-orange-500/10 text-orange-400", card: "border-orange-500/40" },
  atencao: { label: "Atenção", badge: "border-yellow-500/30 bg-yellow-500/10 text-yellow-400", card: "border-yellow-500/30" },
  saudavel: { label: "Saudável", badge: "border-next-cyan/30 bg-next-cyan/10 text-next-cyan", card: "border-border" },
  concluido: { label: "Concluído", badge: "border-green-500/30 bg-green-500/10 text-green-400", card: "border-border" },
  cancelado: { label: "Cancelado", badge: "border-border bg-secondary text-muted-foreground", card: "border-border" },
};

export function projectOperationalState(projeto, today = localDateKey()) {
  if (projeto?.status === "concluido") return PROJECT_HEALTH.concluido;
  if (projeto?.status === "cancelado") return PROJECT_HEALTH.cancelado;
  if (!projeto?.prazo) return PROJECT_HEALTH.atencao;
  if (projeto.prazo < today) return PROJECT_HEALTH.atrasado;
  const due = new Date(`${projeto.prazo}T12:00:00`);
  const current = new Date(`${today}T12:00:00`);
  const days = Math.round((due.getTime() - current.getTime()) / 86_400_000);
  if (days >= 0 && days <= 3) return PROJECT_HEALTH.critico;
  return PROJECT_HEALTH.saudavel;
}

export default function OSProjetos() {
  const { isAdmin, canAccessModule, canPerform } = useAuth();
  const [params, setParams] = useSearchParams();
  const focusedProject = params.get("projeto") || "";
  const clearFocus = () => { const next = new URLSearchParams(params); next.delete("projeto"); setParams(next); };
  const directory = useResponsibleDirectory("Projeto").data || [];
  const [projetos, setProjetos] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [catalogo, setCatalogo] = useState([]);
  const [financeiro, setFinanceiro] = useState([]);
  const [tarefas, setTarefas] = useState([]);
  const [pecas, setPecas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [driveSyncingId, setDriveSyncingId] = useState("");
  const [modal, setModal] = useState(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("todos");
  const [healthFilter, setHealthFilter] = useState("todos");
  const [projectView, setProjectView] = useState("active");
  const [lifecycleDialog, setLifecycleDialog] = useState(null);
  const [structureDialog, setStructureDialog] = useState(null);
  const [portalShare, setPortalShare] = useState(null);
  const [sharingId, setSharingId] = useState("");
  const shareProject = async (project, cliente) => {
    if (sharingId || !project.contrato_id) return;
    const phone = String(cliente?.telefone_whatsapp || "").replace(/\D/g, "");
    if (!phone) { toast.error("Cadastre o WhatsApp do cliente antes de compartilhar."); return; }
    setSharingId(project.id);
    try {
      const cycleId = "project:" + project.id;
      const result = await invokeNextOSBackendFunction("cycleShare", { operation: "get_or_create", cycleId, sendWhatsApp: true, shareRequestId: globalThis.crypto.randomUUID() });
      if (!result?.token) throw new Error("Link não confirmado.");
      setPortalShare({ cliente, phone: phone.length <= 11 ? "55" + phone : phone, url: publicUrl("/portal?c=" + encodeURIComponent(cycleId)), initialPin: result.initialPin || "", automaticWhatsAppStatus: result.whatsappDeliveryStatus, kind: "project" });
    } catch (error) { toast.error(portalShareErrorMessage(error)); }
    finally { setSharingId(""); }
  };

  const load = async () => {
    if (!projetos.length) setLoading(true);
    try {
      const resources = ["Projeto", "Cliente", "Catalogo", "Tarefa", "PecaConteudo"];
      if (canAccessModule("financeiro")) resources.push("Financeiro");
      const data = await authorizedDataService.listResources(resources);
      setProjetos(data.Projeto || []);
      setClientes((data.Cliente || []).filter((item) => item.arquivado !== true));
      setCatalogo((data.Catalogo || []).filter((item) => item.arquivado !== true && item.tipo_item !== "produto"));
      setFinanceiro((data.Financeiro || []).filter((item) => item.arquivado !== true));
      setTarefas(data.Tarefa || []);
      setPecas(data.PecaConteudo || []);
      setLoadError(false);
    } catch { setLoadError(true); } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return projetos.filter((p) => {
      if (focusedProject) return String(p.id) === focusedProject;
      const matchesArchive = projectView === "archived" ? p.arquivado === true : p.arquivado !== true;
      const matchesSearch = !term || [p.nome_projeto, clientes.find((c) => c.id === p.cliente_id)?.nome].filter(Boolean).some((v) => v.toLowerCase().includes(term));
      const matchesStatus = statusFilter === "todos" || p.status === statusFilter;
      const healthKey = Object.entries(PROJECT_HEALTH).find(([, state]) => state === projectOperationalState(p))?.[0] || "saudavel";
      const matchesHealth = healthFilter === "todos" || healthKey === healthFilter;
      return matchesArchive && matchesSearch && matchesStatus && matchesHealth;
    });
  }, [projetos, clientes, search, statusFilter, healthFilter, projectView, focusedProject]);

  const projectProgress = (projeto) => {
    const projectTasks = tarefas.filter((item) => item.projeto_id === projeto.id && item.arquivado !== true);
    const projectPieces = pecas.filter((item) => item.projeto_id === projeto.id && item.arquivado !== true);
    const doneTasks = projectTasks.filter((item) => item.status === "concluida").length;
    const donePieces = projectPieces.filter((item) => ["aprovado", "publicado"].includes(item.status_da_peca)).length;
    const total = projectTasks.length + projectPieces.length;
    const done = doneTasks + donePieces;
    const rawPercent = total ? Math.round((done / total) * 100) : 0;
    const operationallyComplete = projeto.status === "concluido";
    const percent = !operationallyComplete && projectPieces.length === 0 && rawPercent === 100 ? 90 : rawPercent;
    return { projectTasks, projectPieces, doneTasks, donePieces, percent, rawPercent, operationallyComplete };
  };

  const ensureProjectDrive = async (event, projeto) => {
    event?.stopPropagation?.();
    setDriveSyncingId(projeto.id);
    try {
      await driveService.ensureClientStructure({ clienteId: projeto.cliente_id, projetoId: projeto.id });
      toast.success("Drive do projeto sincronizado.");
      void load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível criar o Drive do projeto.");
    } finally { setDriveSyncingId(""); }
  };

  const handleProjectStructureSuccess = (result) => {
    if (Array.isArray(result?.created) && result.created.length) {
      setTarefas((current) => upsertConfirmedRecords(current, result.created));
    }
  };

  const createReceivable = async (event, projeto) => {
    event?.stopPropagation?.();
    if (!isAdmin || !(Number(projeto.valor_venda) > 0)) return;
    if (projeto.contrato_id) {
      toast.info("Use a conta a receber vinculada ao contrato deste projeto.");
      return;
    }
    if (financeiro.some((item) => item.projeto_id === projeto.id && item.tipo_movimento !== "saida" && item.status_pagamento !== "cancelado")) {
      toast.info("Este projeto já possui uma conta a receber vinculada.");
      return;
    }
    const cliente = clientes.find((c) => c.id === projeto.cliente_id);
    const result = unwrapCommandResult(await criarRegistroFinanceiro({
      registro_financeiro: `Projeto | ${projeto.nome_projeto}`,
      tipo_movimento: "entrada",
      natureza: "conta_receber",
      origem_lancamento: "projeto",
      projeto_id: projeto.id,
      cliente_id: projeto.cliente_id,
      favorecido: cliente?.nome || "",
      total_previsto: Number(projeto.valor_venda),
      data_vencimento: projeto.data_inicio || projeto.prazo || "",
      status_pagamento: "pendente",
      saude_financeira: "em_dia",
      observacoes: "Conta a receber gerada manualmente a partir do projeto.",
    }));
    if (result?.id) {
      setFinanceiro((current) => [...current, result]);
      void syncFinancialRecord(result.id);
    }
    toast.success("Conta a receber criada no Financeiro.");
    void load();
  };

  return <div className="os-page">
    <ListToolbar title="Projetos" search={search} onSearchChange={setSearch} searchLabel="Buscar projetos ou clientes"
        actions={<><CompactActionsMenu items={[
          { key: "refresh", label: "Atualizar lista", icon: RefreshCw, onSelect: () => void load() },
        ]} />
        {isAdmin ? <button aria-label="Novo projeto" title="Novo projeto" onClick={() => setModal({ tipo_projeto: "servico_avulso", status: "planejamento", valor_venda: 0, custo_interno: 0 })} className="os-mobile-compact-action flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white"><Plus className="h-4 w-4" /> Novo</button> : null}</>}
        controls={(<FilterDisclosure
        activeCount={(statusFilter !== "todos" ? 1 : 0) + (healthFilter !== "todos" ? 1 : 0) + (projectView !== "active" ? 1 : 0)}
        onClear={() => { setStatusFilter("todos"); setHealthFilter("todos"); setProjectView("active"); }}
      >
        <div className="grid grid-cols-2 gap-2">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}><option value="todos">Status</option>{STATUS.map((status) => <option key={status} value={status}>{({planejamento:"Planejamento",agendado:"Agendado",em_andamento:"Andamento",aprovacao:"Aprovação",concluido:"Concluído",cancelado:"Cancelado"})[status]}</option>)}</select>
          <select value={healthFilter} onChange={(e) => setHealthFilter(e.target.value)} className={inputClass}><option value="todos">Saúde</option>{Object.entries(PROJECT_HEALTH).map(([key, state]) => <option key={key} value={key}>{state.label}</option>)}</select>
          <div className="col-span-2 flex rounded-xl border border-border bg-secondary p-1 ">
            <button type="button" onClick={() => setProjectView("active")} className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold ${projectView === "active" ? "bg-next-pink text-white" : "text-muted-foreground"}`}>Ativos</button>
            <button type="button" onClick={() => setProjectView("archived")} className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold ${projectView === "archived" ? "bg-card text-foreground" : "text-muted-foreground"}`}>Arquivados ({projetos.filter((item) => item.arquivado === true).length})</button>
          </div>
        </div>
      </FilterDisclosure>)}
      />

    {focusedProject ? <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-sm"><span>Projeto solicitado</span><button type="button" onClick={clearFocus} className="font-semibold text-next-pink">Ver todos os projetos</button></div> : null}
    {loadError ? <div role="alert" className="rounded-xl border border-border bg-card p-4 text-sm">Não foi possível confirmar os projetos. <button type="button" onClick={() => void load()} className="font-semibold text-next-pink">Tentar novamente</button></div> : loading && projetos.length === 0 ? <div className="flex h-48 items-center justify-center"><div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-next-pink" /></div> : filtered.length === 0 ? <div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">Nenhum projeto encontrado.</div> : <div className="grid gap-4 lg:grid-cols-2">{filtered.map((projeto) => {
      const cliente = clientes.find((c) => c.id === projeto.cliente_id);
      const produto = catalogo.find((c) => c.id === projeto.produto_catalogo_id);
      const responsible = responsibleIdentity(projeto, directory, { legacyField: "" });
      const usesContractFinance = Boolean(projeto.contrato_id);
      const hasReceivable = financeiro.some((item) => item.projeto_id === projeto.id && item.tipo_movimento !== "saida" && item.status_pagamento !== "cancelado");
      const progress = projectProgress(projeto);
      const operationalState = progress.projectTasks.length === 0 && !["concluido", "cancelado"].includes(projeto.status)
        ? PROJECT_HEALTH.atencao
        : projectOperationalState(projeto);
      const isArchived = projeto.arquivado === true;
      return <article key={projeto.id} onClick={() => { if (!isArchived) setModal(projeto); }} onKeyDown={(event) => { if (!isArchived && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setModal(projeto); } }} role={!isArchived ? "button" : undefined} tabIndex={!isArchived ? 0 : undefined} className={`os-project-card rounded-2xl border bg-card p-5 text-left transition ${!isArchived ? "cursor-pointer hover:-translate-y-0.5 hover:border-next-pink/30 hover:shadow-xl hover:shadow-black/10" : "opacity-85"} ${operationalState.card}`}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 shrink-0 text-next-purple" />
              <h2 className="min-w-0 text-lg font-bold leading-tight text-foreground">{projeto.nome_projeto}</h2>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{cliente?.nome || "Cliente não localizado"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>{produto?.nome_produto || "Personalizado"}</span>
              <span>·</span>
              <span>{projeto.prazo ? `Prazo ${formatDateBR(projeto.prazo)}` : "Sem prazo definido"}</span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">Responsável: <ResponsibleStatus identity={responsible} compact /></div>
          </div>
          <div className="flex shrink-0 items-start gap-2" onClick={(event) => event.stopPropagation()}>
            <span title={`Status operacional · ${projeto.status?.replaceAll("_", " ") || "sem status"}`} className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${operationalState.badge}`}>{operationalState.label}</span>
            <CompactActionsMenu items={isArchived ? [
              { key: "restore", label: "Restaurar projeto", icon: RotateCcw, hidden: !isAdmin, onSelect: () => setLifecycleDialog({ action: "restore", projeto }) },
              { key: "separator-delete", separator: true, hidden: !isAdmin },
              { key: "delete", label: "Excluir permanentemente", icon: Trash2, danger: true, hidden: !isAdmin, onSelect: () => setLifecycleDialog({ action: "purge", projeto }) },
            ] : [
              { key: "portal", label: sharingId === projeto.id ? "Preparando portal..." : "Compartilhar portal", icon: FileCheck2, hidden: !isAdmin || !projeto.contrato_id, disabled: Boolean(sharingId), onSelect: () => void shareProject(projeto, cliente) },
              { key: "edit", label: "Editar projeto", icon: Pencil, onSelect: () => setModal(projeto) },
              { key: "structure", label: progress.projectTasks.length ? "Revisar estrutura" : "Gerar estrutura do projeto", icon: Layers3, onSelect: () => setStructureDialog({ projeto, produto }) },
              { key: "tasks", label: "Abrir tarefas", icon: ListChecks, onSelect: () => { window.location.href = `/os/tarefas?projeto=${encodeURIComponent(projeto.id)}`; } },
              { key: "pieces", label: "Abrir entregáveis", icon: FileCheck2, hidden: !progress.projectPieces.length, onSelect: () => { window.location.href = `/os/pecas?projeto=${encodeURIComponent(projeto.id)}`; } },
              { key: "drive", label: projeto.pasta_drive ? "Abrir Drive" : (driveSyncingId === projeto.id ? "Criando Drive..." : "Criar Drive"), icon: FolderOpen, disabled: driveSyncingId === projeto.id, onSelect: () => projeto.pasta_drive ? window.open(projeto.pasta_drive, "_blank", "noopener,noreferrer") : void ensureProjectDrive(null, projeto) },
              { key: "drive_sync", label: driveSyncingId === projeto.id ? "Sincronizando Drive..." : "Sincronizar Drive", icon: RefreshCw, hidden: !projeto.pasta_drive, disabled: driveSyncingId === projeto.id, onSelect: () => void ensureProjectDrive(null, projeto) },
              { key: "finance", label: usesContractFinance ? "Financeiro pelo contrato" : hasReceivable ? "Financeiro já vinculado" : "Gerar financeiro", icon: DollarSign, hidden: !isAdmin || !(Number(projeto.valor_venda) > 0), disabled: usesContractFinance || hasReceivable, onSelect: () => void createReceivable(null, projeto) },
              { key: "separator-admin", separator: true, hidden: !isAdmin },
              { key: "archive", label: "Arquivar projeto", icon: Archive, hidden: !isAdmin, onSelect: () => setLifecycleDialog({ action: "archive", projeto }) },
            ]} />
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
            <span>Progresso operacional</span>
            <span className="font-semibold text-foreground">{progress.percent}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-foreground/10">
            <div className="h-full rounded-full bg-gradient-to-r from-next-pink to-next-cyan transition-all duration-500" style={{ width: `${progress.percent}%` }} />
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><ListChecks className="h-3.5 w-3.5 text-next-purple" />Tarefas <b className="text-foreground">{progress.doneTasks}/{progress.projectTasks.length}</b></span>
            <span className="inline-flex items-center gap-1.5"><FileCheck2 className="h-3.5 w-3.5 text-next-pink" />Entregáveis <b className="text-foreground">{progress.projectPieces.length ? `${progress.donePieces}/${progress.projectPieces.length}` : "—"}</b></span>
            <span className="inline-flex items-center gap-1.5"><FolderOpen className="h-3.5 w-3.5 text-next-cyan" />Drive <b className="text-foreground">{projeto.pasta_drive ? "pronto" : "—"}</b></span>
            {isAdmin && Number(projeto.valor_venda) > 0 ? <span className="inline-flex items-center gap-1.5"><DollarSign className="h-3.5 w-3.5 text-green-400" />{formatCurrencyBRL(projeto.valor_venda)}</span> : null}
          </div>
          {progress.projectTasks.length === 0 && !isArchived ? (
            <div className="mt-4 flex flex-col gap-3 rounded-xl border border-next-pink/20 bg-next-pink/[0.04] p-3 sm:flex-row sm:items-center sm:justify-between" onClick={(event) => event.stopPropagation()}>
              <div>
                <p className="text-xs font-bold text-foreground">Sem tarefas criadas</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">Gere a estrutura operacional usando o serviço do Catálogo como referência.</p>
              </div>
              <button type="button" onClick={() => setStructureDialog({ projeto, produto })} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-next-pink px-3 py-2 text-xs font-semibold text-white">
                <Layers3 className="h-3.5 w-3.5" /> Gerar estrutura
              </button>
            </div>
          ) : null}
          {!progress.operationallyComplete && progress.rawPercent === 100 && progress.projectPieces.length === 0 ? <div className="mt-3 rounded-lg border border-yellow-500/20 bg-yellow-500/5 px-3 py-2 text-[11px] leading-4 text-yellow-400">Tarefas concluídas. Falta vincular entregáveis ou concluir o projeto.</div> : null}
        </div>

      </article>;
    })}</div>}

    {modal ? <ProjetoModal projeto={modal.id ? modal : null} initial={modal} clientes={clientes} catalogo={catalogo} canSave={isAdmin || canPerform("update", "Projeto")} isAdmin={isAdmin} onClose={() => setModal(null)} onSave={load} onFailure={() => setModal(modal)} /> : null}
    {lifecycleDialog ? <ProjectLifecycleDialog action={lifecycleDialog.action} projeto={lifecycleDialog.projeto} open onOpenChange={(open) => { if (!open) setLifecycleDialog(null); }} onSuccess={load} /> : null}
    {portalShare ? <PortalShareDialog share={portalShare} onClose={() => setPortalShare(null)} /> : null}
    {structureDialog ? <ProjectStructureDialog projeto={structureDialog.projeto} produto={structureDialog.produto} tarefas={tarefas.filter((item) => item.projeto_id === structureDialog.projeto.id)} onClose={() => setStructureDialog(null)} onSuccess={handleProjectStructureSuccess} /> : null}
  </div>;
}

function ProjetoModal({ projeto, initial, clientes, catalogo, canSave, isAdmin, onClose, onSave, onFailure }) {
  const [form, setForm] = useState(projeto || initial || {});
  const [saving, setSaving] = useState(false);
  const [confirmationPending, setConfirmationPending] = useState(false);
  const attemptRef = useRef(null);
  if (!attemptRef.current) attemptRef.current = createProjectSaveAttempt(() => {
    const active = getCurrentAccessProfile();
    return active?.empresa_id && active.empresa_id === getSelectedNextOSEmpresaId()
      ? getOperationalAccessScope() : "";
  });
  const attempt = attemptRef.current;
  const native = appParams.nativeSession === true;
  const requestClose = () => {
    if (native && attempt.isBusy()) return;
    if (native && attempt.needsConfirmation()) {
      if (!window.confirm("A gravação pode ter sido concluída. Fechar sem confirmar? Confira a lista antes de criar outro projeto.")) return;
      void onSave();
    }
    onClose();
  };
  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const save = async () => {
    if (native && !attempt.canSubmit()) return;
    setSaving(true);
    try {
      const data = {
        nome_projeto: form.nome_projeto || "",
        cliente_id: form.cliente_id || "",
        produto_catalogo_id: form.produto_catalogo_id || "",
        contrato_id: form.contrato_id || "",
        tipo_projeto: form.tipo_projeto || "servico_avulso",
        status: form.status || "planejamento",
        data_inicio: form.data_inicio || "",
        prazo: form.prazo || "",
        data_gravacao: form.data_gravacao || "",
        responsavel_id: form.responsavel_id || "",
        briefing: form.briefing || "",
        observacoes: form.observacoes || "",
        ...(isAdmin ? {
          valor_venda: Number(form.valor_venda || 0),
          custo_interno: Number(form.custo_interno || 0),
        } : {}),
      };
      const expectedRevision = projeto?.native_revision;
      const action = form.id ? "update" : "create";
      const options = {
        ...(form.id ? { id: form.id } : {}),
        ...(expectedRevision ? { expectedRevision } : {}),
        data,
      };
      if (!native && !expectedRevision) onClose();
      if (native) {
        const record = await attempt.submit(action, options, (method, payload) =>
          authorizedDataService.command("Projeto", method, payload));
        if (!record) return;
      } else {
        await authorizedDataService.command("Projeto", action, options);
      }
      if (native || expectedRevision) onClose();
      void onSave();
    } catch (error) {
      if (["PROJECT_REVISION_CHANGED", "PROJECT_REVISION_REQUIRED"].includes(error?.code)) {
        toast.error("O projeto mudou. Abra novamente para conferir os dados antes de salvar.");
        onClose();
        void onSave();
      } else if (error?.code === "PROJECT_SAVE_SCOPE_CHANGED") {
        toast.error(error.message);
        onClose();
        void onSave();
      } else if (native && attempt.needsConfirmation()) {
        setConfirmationPending(true);
        toast.error("Não foi possível confirmar a gravação. Tente confirmar o mesmo envio.");
      } else {
        toast.error(error?.message || "Não foi possível salvar o projeto.");
        if (!native) onFailure?.();
      }
    }
    finally { setSaving(false); }
  };
  return <div className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={requestClose}><div className="os-modal-panel max-h-[calc(100dvh-2rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-card p-6" onClick={(e) => e.stopPropagation()}>
    <div className="os-modal-header mb-5 flex justify-between"><div><h2 className="text-xl font-black">{form.id ? "Editar projeto" : "Novo projeto"}</h2><p className="text-xs text-muted-foreground">Use para vídeo institucional, produção One-Demand, campanha, site ou outro trabalho com começo e fim.</p></div><button onClick={requestClose} aria-label="Fechar projeto" disabled={native && saving}><X className="h-5 w-5" /></button></div>
    <fieldset className="min-w-0" disabled={native && (saving || confirmationPending)}>
    <div className="grid gap-3 md:grid-cols-2">
      <Field label="Nome do projeto *"><input value={form.nome_projeto || ""} onChange={(e) => set("nome_projeto", e.target.value)} className={inputClass} /></Field>
      <Field label="Cliente *"><select value={form.cliente_id || ""} onChange={(e) => set("cliente_id", e.target.value)} disabled={!isAdmin && !!form.id} className={inputClass}><option value="">Selecionar...</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Field>
      <Field label="Serviço"><select value={form.produto_catalogo_id || ""} onChange={(e) => { const productId = e.target.value; const product = catalogo.find((item) => item.id === productId); setForm((current) => ({ ...current, produto_catalogo_id: productId, ...(product ? { valor_venda: Number(product.preco || 0), custo_interno: Number(product.custo_interno || 0) } : {}) })); }} disabled={!isAdmin && !!form.id} className={inputClass}><option value="">Personalizado</option>{catalogo.filter((p) => ["Projeto", "One-Demand", "One-demand"].includes(p.linha)).map((p) => <option key={p.id} value={p.id}>{p.nome_produto}</option>)}</select></Field>
      <Field label="Tipo"><select value={form.tipo_projeto || "servico_avulso"} onChange={(e) => set("tipo_projeto", e.target.value)} disabled={!isAdmin && !!form.id} className={inputClass}><option value="servico_avulso">One-Demand</option><option value="projeto">Projeto</option></select></Field>
      <Field label="Status"><select value={form.status || "planejamento"} onChange={(e) => set("status", e.target.value)} className={inputClass}>{STATUS.map((s) => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}</select></Field>
      <Field label="Data de início"><input type="date" value={form.data_inicio || ""} onChange={(e) => set("data_inicio", e.target.value)} className={inputClass} /></Field>
      <Field label="Data de gravação"><input type="date" value={form.data_gravacao || ""} onChange={(e) => set("data_gravacao", e.target.value)} className={inputClass} /></Field>
      <Field label="Prazo *"><input type="date" value={form.prazo || ""} onChange={(e) => set("prazo", e.target.value)} className={inputClass} /></Field>
      <div className="md:col-span-2"><ResponsibleUserSelect resource="Projeto" value={form.responsavel_id || ""} onChange={(value) => set("responsavel_id", value)} required disabled={saving || (!isAdmin && !!form.id)} label="Responsável operacional do projeto" /></div>
      {isAdmin ? <><Field label="Valor de venda (R$)"><input type="number" step="0.01" value={form.valor_venda ?? 0} onChange={(e) => set("valor_venda", e.target.value)} className={inputClass} /></Field><Field label="Custo interno (R$)"><input type="number" min="0" step="0.01" value={form.custo_interno ?? 0} onChange={(e) => set("custo_interno", e.target.value)} className={inputClass} /><p className="mt-1 text-xs text-muted-foreground">Copiado do Catálogo quando houver serviço selecionado. Em projeto personalizado, informe manualmente.</p></Field></> : null}
    </div>
    <div className="mt-3 space-y-3"><Field label="Briefing"><textarea rows={4} value={form.briefing || ""} onChange={(e) => set("briefing", e.target.value)} className={`${inputClass} resize-none`} /></Field><Field label="Observações"><textarea rows={3} value={form.observacoes || ""} onChange={(e) => set("observacoes", e.target.value)} className={`${inputClass} resize-none`} /></Field></div>
    </fieldset>
    {confirmationPending ? <p role="status" className="mt-3 text-sm text-muted-foreground">A gravação pode ter sido concluída. Confirme o mesmo envio antes de editar estes dados.</p> : null}
    <div className="os-modal-footer mt-6 flex justify-end gap-3"><button onClick={requestClose} disabled={native && saving} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm">Cancelar</button>{canSave ? <button onClick={() => void save()} disabled={saving || !form.nome_projeto || !form.cliente_id || !form.responsavel_id || !form.prazo} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Salvando..." : confirmationPending ? "Confirmar envio" : "Salvar projeto"}</button> : null}</div>
  </div></div>;
}

function Info({ label, value }) { return <div className="rounded-xl border border-border bg-secondary p-3"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p><div className="mt-1 font-medium text-foreground">{value}</div></div>; }
function Field({ label, children }) { return <label className="block"><span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">{label}</span>{children}</label>; }
const inputClass = "w-full rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground focus:border-next-pink/50 focus:outline-none disabled:opacity-60";
