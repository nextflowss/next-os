// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, CheckCircle2, Circle, ExternalLink, FileText, FolderOpen, Loader2, MessageCircle, MoreHorizontal, Sparkles, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { findCycleRoteiroConversationId, roteiroTaskUrl } from "./roteiroTaskNavigation";
import { atualizarCiclo } from "@/commands/ciclos/ciclo.commands";
import { cicloService } from "@/services/ciclos/ciclo.service";
import { tarefaService } from "@/services/producao/tarefa.service";
import { recordingMaterialsService } from "@/services/producao/recording-materials.service";
import { persistMonthlyBriefing } from "./monthlyBriefingPersistence";
import { persistMonthlyPlanning } from "./monthlyPlanningPersistence";
import { atualizarTarefa, concluirTarefa } from "@/commands/producao/tarefa.commands";
import { DriveFolderLink } from "@/components/os/DriveFolderLink";
import { OrganizarBriefingIAModal } from "@/features/os/shared/OrganizarBriefingIAModal";
import { formatDateBR } from "@/lib/date-format";
import { unwrapCommandResult } from "@/services/core/command-result";
import { getLatestProductionScriptLink, getTaskDriveShortcuts, resolveDriveFolderForTask } from "@/services/drive/driveFolders";
import { TaskTimeTrackingPanel } from "@/features/os/tarefas/TaskTimeTrackingPanel";
import CycleScriptStatus from "@/components/os/CycleScriptStatus";
import { WeeklyScriptMilestonesPanel } from "@/features/os/roteiros/WeeklyScriptMilestonesPanel";
import { cyclePeriodDisplay } from "@/services/contratos/contract-cycle-period";
import {
  activeCyclePieces,
  getTaskCompletionRequirements,
  isMonthlyPublicationTask,
  isRecordingScheduleTask,
} from "@/services/producao/task-completion-rules";

const PUBLISHABLE_TYPES = new Set(["reels", "video_curto", "storytelling", "criativo_campanha", "video_institucional", "stories", "carrossel", "arte_estatica", "foto"]);

export function isOperationalCycleTask(task = {}) {
  if (!task?.id || !task?.ciclo_mensal_id || task?.peca_conteudo_id) return false;
  return ["briefing", "planejamento", "roteiro", "gravacao", "edicao", "publicacao"].includes(String(task?.tipo || ""));
}

function whatsappHref(value = "", message = "") {
  let digits = String(value || "").replace(/\D/g, "");
  if ([10, 11].includes(digits.length)) digits = `55${digits}`;
  if (!digits) return "";
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

function monthlyBriefingMessage(cliente, ciclo) {
  const periodLabel = cyclePeriodDisplay(ciclo, {}, "numeric") || "próximo período";
  const firstName = String(cliente?.nome || "").trim().split(/\s+/)[0] || "tudo bem";
  return `Olá, ${firstName}! 👋\n\nVamos preparar os vídeos do período *${periodLabel}*. Conta pra gente o que está acontecendo no seu negócio:\n\n*1. Qual é a sua principal prioridade neste período?*\nPor exemplo: fazer mais pessoas conhecerem a empresa, trazer clientes para a loja ou receber mais contatos no WhatsApp. Escolha o que é mais importante agora.\n\n*2. O que você quer destacar nos vídeos?*\nPode indicar até 3 produtos, serviços ou assuntos. Se tiver promoção, lançamento ou evento, mande os detalhes, incluindo valores e datas quando houver.\n\n*3. O que os clientes mais perguntam ou comentam no atendimento?*\nConte 1 ou 2 situações reais. Pode ser uma dúvida, reclamação ou algo que faz a pessoa desistir da compra. Vale contar do jeito que o cliente falou.\n\n*4. O que conseguimos mostrar na gravação?*\nPode ser um produto funcionando, um bastidor, um resultado real ou uma história de cliente. Diga também quem pode participar.\n\n*5. Tem algo que não podemos falar ou mostrar?*\nAlgum preço, pessoa, informação ou assunto que devemos evitar?\n\nPode responder por número, em *texto ou áudio*. Se não souber algum ponto, pode dizer “preciso de sugestão”.\n\nSe tiver algum vídeo que gostou, mande também. *Você conta o que acontece no negócio; a Next organiza as ideias e prepara os roteiros.* 🙌`;
}

function recordingSchedulingMessage(cliente, event) {
  const firstName = String(cliente?.nome || "").trim().split(/\s+/)[0] || "tudo bem";
  const scheduledDate = event?.data ? formatDateBR(event.data) : "";
  const scheduledTime = String(event?.hora_inicio || "").trim();
  const scheduleLabel = [scheduledDate, scheduledTime ? `às ${scheduledTime}` : ""].filter(Boolean).join(" ");
  if (scheduleLabel) {
    return `Olá, ${firstName}! 👋\n\nSua gravação está agendada para *${scheduleLabel}*. Podemos confirmar esse horário?\n\nSe precisar ajustar, me avise por aqui.`;
  }
  return `Olá, ${firstName}! 👋\n\nVamos agendar a gravação. Qual dia e horário funcionam melhor para você?`;
}

function taskKind(task) {
  if (task?.tipo === "briefing") return "briefing";
  if (task?.tipo === "planejamento") return "planejamento";
  if (task?.tipo === "roteiro") return "roteiro";
  if (isRecordingScheduleTask(task)) return "agendamento";
  if (task?.tipo === "gravacao") return "gravacao";
  if (task?.tipo === "edicao") return "edicao";
  if (isMonthlyPublicationTask(task) || task?.tipo === "publicacao") return "publicacao";
  return "outro";
}

function StatusLine({ done, title, detail }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-secondary/60 px-3 py-3">
      {done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-400" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/50" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground">{title}</p>
        {detail ? <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p> : null}
      </div>
    </div>
  );
}

function ProductionScriptLink({ script }) {
  if (!script?.url) return null;
  return (
    <a
      href={script.url}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-3 rounded-xl border border-next-cyan/20 bg-next-cyan/[0.05] p-3 transition hover:bg-next-cyan/[0.09]"
    >
      <FileText className="h-4 w-4 shrink-0 text-next-cyan" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-foreground">Roteiro de produção</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">Abrir o PDF usado na gravação e na edição.</p>
      </div>
      <ExternalLink className="h-4 w-4 shrink-0 text-next-cyan" />
    </a>
  );
}

function ModalShell({ task, cliente, ciclo, onClose, onOpenAdvanced, children }) {
  return (
    <div className="os-modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="os-modal-panel flex min-h-0 max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card" onClick={(event) => event.stopPropagation()}>
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-next-pink">Próxima ação</p>
            <h2 className="mt-1 truncate text-xl font-black text-foreground">{task?.titulo || "Tarefa"}</h2>
            <p className="mt-1 truncate text-xs text-muted-foreground">{[cliente?.nome, ciclo?.nome_ciclo].filter(Boolean).join(" · ")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar"><X className="h-5 w-5 text-muted-foreground" /></button>
        </div>

        <div className="os-modal-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 py-5">
          {children}
        </div>

        <div className="shrink-0 flex items-center justify-between gap-3 border-t border-border px-5 py-4">
          <button type="button" onClick={onOpenAdvanced} className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground">
            <MoreHorizontal className="h-4 w-4" /> Mais opções
          </button>
          <button type="button" onClick={onClose} className="rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground/70">Fechar</button>
        </div>
      </div>
    </div>
  );
}

export function OperationalCycleTaskModal({
  task,
  cliente,
  ciclo,
  pecas = [],
  tarefas = [],
  agenda = [],
  roteiroGeracoes = [],
  completionAllowed = true,
  ensureDrive,
  onClose,
  onSaved,
  onOpenAgenda,
  onOpenAdvanced,
  onManualStatus,
}) {
  const kind = taskKind(task);
  const [saving, setSaving] = useState(false);
  const savingBriefingRef = useRef(false);
  const savingPlanningRef = useRef(false);
  const [briefingModalOpen, setBriefingModalOpen] = useState(false);
  const [recordingMaterials, setRecordingMaterials] = useState(() =>
    recordingMaterialsService.peek(task?.id) || { folders: [], editingTask: null });
  const [recordingMaterialsLoading, setRecordingMaterialsLoading] = useState(false);
  const [recordingMaterialsError, setRecordingMaterialsError] = useState("");
  const [releasingFolderId, setReleasingFolderId] = useState("");
  const [draft, setDraft] = useState(() => {
    if (kind === "briefing") return String(task?.descricao || ciclo?.briefing_mensal || "");
    if (kind === "planejamento") return String(task?.descricao || ciclo?.pautas_mes || "");
    return String(task?.descricao || "");
  });

  const completion = useMemo(() => getTaskCompletionRequirements({
    task,
    tasks: tarefas,
    agenda,
    pieces: pecas,
    cycle: ciclo,
    generations: roteiroGeracoes,
  }), [task, tarefas, agenda, pecas, ciclo, roteiroGeracoes]);

  const cyclePieces = useMemo(() => activeCyclePieces(pecas, ciclo?.id || ""), [pecas, ciclo?.id]);

  const publishPieces = useMemo(() => cyclePieces.filter((piece) => PUBLISHABLE_TYPES.has(String(piece?.tipo_de_peca || ""))), [cyclePieces]);

  const latestScriptAdjustment = kind === "roteiro"
    ? String(task?.descricao || "").split("\n").filter((line) => line.includes("Ajuste de roteiro:")).at(-1) || ""
    : "";
  const readyEdits = publishPieces.filter((piece) => Boolean(String(piece?.link_do_arquivo || "").trim()) || ["aprovado", "publicado"].includes(String(piece?.status_da_peca || "")));
  const readyPublications = publishPieces.filter((piece) => piece?.publicado === true || piece?.status_da_peca === "publicado" || Boolean(piece?.data_publicacao_prevista));
  const scheduleEvents = agenda
    .filter((event) => event?.arquivado !== true && event?.status !== "cancelado" && event?.tipo === "gravacao"
      && (event?.tarefa_id === task?.id || (!event?.tarefa_id && event?.ciclo_mensal_id === ciclo?.id)))
    .sort((a, b) => `${b.data || ""} ${b.hora_inicio || ""}`.localeCompare(`${a.data || ""} ${a.hora_inicio || ""}`));
  const scheduleEvent = scheduleEvents[0] || null;

  const driveFolder = resolveDriveFolderForTask(task, ciclo || {}, {}, {});
  const driveShortcuts = getTaskDriveShortcuts(task, ciclo || {}, cliente || {}, {}, {});
  const productionScript = getLatestProductionScriptLink(roteiroGeracoes, ciclo?.id || "");
  const roteiroConversationId = findCycleRoteiroConversationId(roteiroGeracoes, ciclo?.id, cliente?.id);
  const roteiroTaskHref = roteiroTaskUrl({ clientId: cliente?.id, cycleId: ciclo?.id, conversationId: roteiroConversationId });

  const loadRecordingMaterials = async ({ force = false, silent = false } = {}) => {
    if (kind !== "gravacao" || !task?.id) return;
    const cached = recordingMaterialsService.peek(task.id);
    if (cached && !force) {
      setRecordingMaterials(cached);
      setRecordingMaterialsError("");
      return;
    }

    if (!silent) setRecordingMaterialsLoading(true);
    setRecordingMaterialsError("");
    try {
      const result = force
        ? await recordingMaterialsService.refresh(task.id)
        : await recordingMaterialsService.list(task.id);
      setRecordingMaterials({
        folders: Array.isArray(result?.folders) ? result.folders : [],
        editingTask: result?.editingTask || null,
      });
    } catch (error) {
      setRecordingMaterialsError(error?.message || "Não foi possível consultar as pastas de gravação.");
    } finally {
      if (!silent) setRecordingMaterialsLoading(false);
    }
  };

  useEffect(() => {
    if (kind !== "gravacao" || !task?.id) return undefined;

    const cached = recordingMaterialsService.peek(task.id);
    if (cached) {
      setRecordingMaterials(cached);
      setRecordingMaterialsError("");
    } else {
      void loadRecordingMaterials();
    }

    return recordingMaterialsService.subscribe(task.id, (result) => {
      setRecordingMaterials({
        folders: Array.isArray(result?.folders) ? result.folders : [],
        editingTask: result?.editingTask || null,
      });
      setRecordingMaterialsError("");
      setRecordingMaterialsLoading(false);
    });
  }, [kind, task?.id, ciclo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const releaseRecordingMaterial = async (folder) => {
    if (!folder?.id || releasingFolderId) return;
    setReleasingFolderId(folder.id);
    try {
      const result = await recordingMaterialsService.release(task.id, folder.id);
      setRecordingMaterials({
        folders: Array.isArray(result?.folders) ? result.folders : recordingMaterials.folders,
        editingTask: result?.editingTask || recordingMaterials.editingTask,
      });
      toast.success(result?.idempotent
        ? `${folder.label} já estava liberada para edição.`
        : `${folder.label} liberada. O aviso ao editor seguirá o horário comercial.`);
    } catch (error) {
      toast.error(error?.message || "Não foi possível liberar esta pasta para edição.");
    } finally {
      setReleasingFolderId("");
    }
  };

  const refreshAndClose = () => {
    // A confirmacao da gravacao e independente do refresh da lista. Uma
    // falha de consulta apos o commit nao pode mostrar erro de salvamento.
    onClose?.();
    void Promise.resolve().then(() => onSaved?.()).catch(() =>
      toast.warning("A etapa foi salva. Atualize a tela para visualizar as alterações."));
  };

  const saveBriefing = async (content, pautasSugeridas = "") => {
    const normalized = String(content || "").trim();
    if (normalized.length < 20) {
      toast.warning("Cole a resposta do cliente ou organize o briefing antes de salvar.");
      return;
    }
    if (savingBriefingRef.current) return;
    savingBriefingRef.current = true;
    setDraft(normalized);
    setSaving(true);
    try {
      await persistMonthlyBriefing({
        cycle: ciclo, task, briefing: normalized, pautas: pautasSugeridas,
        updateCycle: atualizarCiclo, updateTask: atualizarTarefa, completeTask: concluirTarefa,
        readCycle: cicloService.getById, readTask: tarefaService.getById,
      });
      toast.success("Briefing, pautas e conclusão confirmados no Next OS.");
      onClose?.();
      // Atualizar as listas não faz parte da transação já confirmada.
      // Falha de refresh não pode ser apresentada como falha do salvamento.
      void Promise.resolve().then(() => onSaved?.()).catch(() =>
        toast.warning("Briefing salvo; atualize a tela para visualizar as alterações."));
    } catch (error) {
      toast.error(error?.message || "Não foi possível confirmar o briefing. O texto foi mantido.");
    } finally {
      savingBriefingRef.current = false;
      setSaving(false);
    }
  };

  const savePlanning = async () => {
    const normalized = String(draft || "").trim();
    if (normalized.length < 10) {
      toast.warning("Revise ou escreva as pautas do período antes de aprovar.");
      return;
    }
    const previousBlock = completion.missing.find((item) => String(item).startsWith("Concluir primeiro:"));
    if (previousBlock) {
      toast.warning(previousBlock);
      return;
    }
    if (savingPlanningRef.current) return;
    savingPlanningRef.current = true;
    setSaving(true);
    try {
      const result = await persistMonthlyPlanning({
        cycle: ciclo,
        task,
        planning: normalized,
        updateCycle: atualizarCiclo,
        updateTask: atualizarTarefa,
        completeTask: concluirTarefa,
        readCycle: cicloService.getById,
        readTask: tarefaService.getById,
      });
      toast.success(result.recoveredAfterLostResponse
        ? "Planejamento confirmado no servidor após a reconexão."
        : "Planejamento aprovado e etapa concluída.");
      refreshAndClose();
    } catch (error) {
      toast.error(error?.message || "Não foi possível confirmar o planejamento. As pautas foram mantidas.");
    } finally {
      savingPlanningRef.current = false;
      setSaving(false);
    }
  };

  const completeManualTask = async () => {
    if (!completionAllowed) {
      toast.warning("Aguarde a confirmação dos dados do ciclo antes de concluir.");
      return;
    }
    if (!completion.ready) {
      toast.warning("Ainda existe uma etapa obrigatória pendente.", { description: completion.missing.join(" · ") });
      return;
    }
    setSaving(true);
    try {
      if (task.status !== "concluida") {
        const result = await concluirTarefa(task.id);
        unwrapCommandResult(result);
        for (const warning of result.meta?.warnings || []) toast.warning(warning);
      }
      toast.success("Etapa concluída.");
      await refreshAndClose();
    } catch (error) {
      toast.error(error?.message || "Não foi possível concluir a etapa.");
    } finally {
      setSaving(false);
    }
  };

  const ensureDriveStructure = async () => {
    if (!ensureDrive || !cliente?.id || !ciclo?.id) return;
    try {
      await ensureDrive.mutateAsync({ clienteId: cliente.id, cicloId: ciclo.id, mesReferencia: ciclo.mes_referencia });
      await onSaved?.();
      if (kind === "gravacao" && task?.id) void recordingMaterialsService.markChanged(task.id);
    } catch (error) {
      toast.error(error?.message || "Não foi possível preparar as pastas do Drive.");
    }
  };

  const openAgenda = (event = null) => {
    onClose?.();
    onOpenAgenda?.({ task, event });
  };

  const briefingWhatsapp = whatsappHref(cliente?.telefone_whatsapp, monthlyBriefingMessage(cliente, ciclo));
  const scheduleWhatsapp = whatsappHref(cliente?.telefone_whatsapp, recordingSchedulingMessage(cliente, scheduleEvent));

  return (
    <>
      <ModalShell task={task} cliente={cliente} ciclo={ciclo} onClose={onClose} onOpenAdvanced={onOpenAdvanced}>
        {kind === "briefing" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-next-cyan/20 bg-next-cyan/5 p-4">
              <p className="text-sm font-semibold text-foreground">1. Solicite o briefing</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Envie as perguntas pelo WhatsApp. Quando o cliente responder, cole a resposta abaixo ou use áudio no organizador com IA.</p>
              {briefingWhatsapp ? (
                <a href={briefingWhatsapp} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 rounded-xl border border-green-500/20 bg-green-500/10 px-3 py-2 text-sm font-semibold text-green-400">
                  <MessageCircle className="h-4 w-4" /> Abrir WhatsApp
                </a>
              ) : null}
            </div>

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">Resposta / briefing</span>
              <textarea rows={8} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Cole aqui a resposta do cliente..." className="w-full resize-y rounded-xl border border-border bg-secondary px-3 py-3 text-sm text-foreground outline-none focus:border-next-pink/50" />
            </label>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setBriefingModalOpen(true)} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                <Wand2 className="h-4 w-4" /> Organizar e salvar com IA
              </button>
              <button type="button" onClick={() => void saveBriefing(draft)} disabled={saving || !draft.trim()} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Salvar sem IA
              </button>
            </div>
          </div>
        ) : null}

        {kind === "planejamento" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-secondary/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Briefing usado como base</p>
              <p className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-foreground/80">{ciclo?.briefing_mensal || "Briefing ainda não salvo."}</p>
            </div>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">Pautas do período</span>
              <textarea rows={9} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Revise as pautas sugeridas pela IA ou escreva o plano do período..." className="w-full resize-y rounded-xl border border-border bg-secondary px-3 py-3 text-sm text-foreground outline-none focus:border-next-pink/50" />
            </label>
            <button type="button" onClick={() => void savePlanning()} disabled={saving || !draft.trim()} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Aprovar planejamento
            </button>
          </div>
        ) : null}

        {kind === "roteiro" ? (
          <div className="space-y-4">
            {latestScriptAdjustment ? (
              <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-4 py-3">
                <p className="text-xs font-bold text-amber-200">Último ajuste solicitado pelo cliente</p>
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-foreground/80">{latestScriptAdjustment.replace(/^.*Ajuste de roteiro:\s*/i, "")}</p>
              </div>
            ) : null}
            <CycleScriptStatus generations={roteiroGeracoes} cycle={ciclo} />
            <WeeklyScriptMilestonesPanel cycleId={ciclo?.id} task={task} onSaved={onSaved} />
            <Link to={roteiroTaskHref} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4" /> Abrir pacote de roteiros
            </Link>
            <p className="text-xs text-muted-foreground">A etapa mensal de roteiro só será concluída quando todos os vídeos estiverem aprovados ou liberados individualmente.</p>
            {completion.missing.length > 0 && <p className="text-xs text-muted-foreground">{completion.missing.join(" · ")}</p>}
          </div>
        ) : null}

        {kind === "agendamento" ? (
          <div className="space-y-4">
            <StatusLine
              done={Boolean(scheduleEvent)}
              title={scheduleEvent ? `Gravação agendada para ${formatDateBR(scheduleEvent.data)}` : "Definir data e horário da gravação"}
              detail={scheduleEvent?.hora_inicio ? `Horário: ${scheduleEvent.hora_inicio}` : "A tarefa conclui automaticamente quando existir um agendamento."}
            />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => openAgenda(null)} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">
                <CalendarDays className="h-4 w-4" /> Agendar nova data
              </button>
              {scheduleWhatsapp ? <a href={scheduleWhatsapp} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-green-500/20 bg-green-500/10 px-4 py-2.5 text-sm font-semibold text-green-400"><MessageCircle className="h-4 w-4" /> WhatsApp</a> : null}
            </div>
            {scheduleEvents.length ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Agendamentos desta tarefa</p>
                <div className="flex flex-wrap gap-2">
                  {scheduleEvents.map((event) => (
                    <button key={event.id} type="button" onClick={() => openAgenda(event)} className="inline-flex items-center gap-2 rounded-xl border border-next-cyan/20 bg-next-cyan/5 px-3 py-2 text-xs font-semibold text-next-cyan hover:bg-next-cyan/10">
                      <CalendarDays className="h-3.5 w-3.5" /> {formatDateBR(event.data)} · {event.hora_inicio}{event.hora_fim ? `–${event.hora_fim}` : ""}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {kind === "gravacao" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-secondary/60 p-4">
              <p className="text-sm font-semibold text-foreground">Materiais da gravação</p>
              <p className="mt-1 text-xs text-muted-foreground">Cada pasta pode ser liberada assim que o material estiver nela. Na primeira liberação, a edição entra em andamento automaticamente e o editor recebe o link da pasta.</p>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {driveShortcuts.length ? driveShortcuts.map((shortcut) => (
                <DriveFolderLink
                  key={shortcut.key}
                  url={shortcut.url}
                  label={shortcut.label}
                  loading={ensureDrive?.isPending}
                  onCreate={!shortcut.url ? () => void ensureDriveStructure() : undefined}
                  createLabel="Preparar pasta"
                />
              )) : (
                <DriveFolderLink
                  url={driveFolder.url}
                  label={driveFolder.label || "Selecionados"}
                  loading={ensureDrive?.isPending}
                  onCreate={!driveFolder.url ? () => void ensureDriveStructure() : undefined}
                  createLabel="Preparar pasta"
                />
              )}
              <ProductionScriptLink script={productionScript} />
            </div>

            <div className="rounded-xl border border-next-cyan/15 bg-next-cyan/[0.04] p-3">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-foreground">Pastas de gravação</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Abra a pasta, envie os arquivos e depois libere somente aquela gravação.</p>
                </div>
                <button type="button" onClick={() => void loadRecordingMaterials({ force: true })} disabled={recordingMaterialsLoading} className="rounded-lg border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground disabled:opacity-50">
                  {recordingMaterialsLoading ? "Atualizando..." : "Atualizar"}
                </button>
              </div>

              {recordingMaterialsLoading ? (
                <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Consultando pastas...</div>
              ) : recordingMaterialsError ? (
                <div className="rounded-lg border border-amber-400/20 bg-amber-400/[0.05] p-3 text-xs text-amber-200">
                  {recordingMaterialsError}
                </div>
              ) : recordingMaterials.folders.length ? (
                <div className="space-y-2">
                  {recordingMaterials.folders.map((folder) => (
                    <div key={folder.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card/60 p-3 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {folder.released ? <CheckCircle2 className="h-4 w-4 shrink-0 text-green-400" /> : <Circle className="h-4 w-4 shrink-0 text-muted-foreground/60" />}
                          <p className="truncate text-sm font-semibold text-foreground">{folder.label}</p>
                        </div>
                        <p className={`mt-1 pl-6 text-xs ${folder.released ? "text-green-400" : "text-muted-foreground"}`}>
                          {folder.released ? "Liberada para edição" : "Aguardando liberação"}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <a href={folder.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-3 py-2 text-xs font-semibold text-foreground">
                          <ExternalLink className="h-3.5 w-3.5" /> Abrir pasta
                        </a>
                        {!folder.released ? (
                          <button type="button" onClick={() => void releaseRecordingMaterial(folder)} disabled={Boolean(releasingFolderId)} className="inline-flex items-center gap-1.5 rounded-lg bg-next-pink px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                            {releasingFolderId === folder.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Liberar
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-3 text-xs text-muted-foreground">Nenhuma pasta “Gravação N” encontrada. Prepare a estrutura do Drive e atualize.</p>
              )}
            </div>

            {recordingMaterials.editingTask?.status === "em_andamento" ? (
              <div className="rounded-xl border border-green-500/20 bg-green-500/[0.06] px-4 py-3 text-xs text-green-300">
                Edição em andamento. Novas pastas liberadas serão enviadas ao editor sem reiniciar a tarefa.
              </div>
            ) : null}

            <button type="button" onClick={() => void completeManualTask()} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Concluir gravação
            </button>
          </div>
        ) : null}

        {kind === "edicao" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-secondary/60 p-4">
              <p className="text-sm font-semibold text-foreground">Materiais da edição</p>
              <p className="mt-1 text-xs text-muted-foreground">Abra os materiais selecionados e o roteiro de produção antes de editar.</p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {driveShortcuts.length ? driveShortcuts.map((shortcut) => (
                <DriveFolderLink
                  key={shortcut.key}
                  url={shortcut.url}
                  label={shortcut.label}
                  loading={ensureDrive?.isPending}
                  onCreate={!shortcut.url ? () => void ensureDriveStructure() : undefined}
                  createLabel="Preparar pasta"
                />
              )) : (
                <DriveFolderLink
                  url={driveFolder.url}
                  label={driveFolder.label || "Selecionados para edição"}
                  loading={ensureDrive?.isPending}
                  onCreate={!driveFolder.url ? () => void ensureDriveStructure() : undefined}
                  createLabel="Preparar pasta"
                />
              )}
              <ProductionScriptLink script={productionScript} />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-next-cyan/20 bg-next-cyan/5 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Arquivos finais</p>
                <p className="mt-0.5 text-xs text-muted-foreground">A etapa fecha quando todos os entregáveis necessários tiverem arquivo final.</p>
              </div>
              <span className={`text-lg font-black ${readyEdits.length === publishPieces.length && publishPieces.length ? "text-green-400" : "text-next-cyan"}`}>{readyEdits.length}/{publishPieces.length}</span>
            </div>
            <div className="space-y-2">
              {publishPieces.map((piece) => (
                <StatusLine key={piece.id} done={readyEdits.some((item) => item.id === piece.id)} title={piece.tema_titulo || piece.nome_peca} detail={piece.link_do_arquivo ? "Arquivo final enviado" : "Aguardando arquivo final"} />
              ))}
            </div>
            <Link to={`/os/pecas?ciclo=${ciclo?.id || ""}`} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">
              <FolderOpen className="h-4 w-4" /> Abrir entregáveis
            </Link>
          </div>
        ) : null}

        {kind === "publicacao" ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-next-purple/20 bg-next-purple/5 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Publicações programadas</p>
                <p className="mt-0.5 text-xs text-muted-foreground">A etapa fecha quando todos os entregáveis publicáveis tiverem data ou já estiverem publicados.</p>
              </div>
              <span className={`text-lg font-black ${readyPublications.length === publishPieces.length && publishPieces.length ? "text-green-400" : "text-next-purple"}`}>{readyPublications.length}/{publishPieces.length}</span>
            </div>
            <div className="space-y-2">
              {publishPieces.map((piece) => (
                <StatusLine
                  key={piece.id}
                  done={readyPublications.some((item) => item.id === piece.id)}
                  title={piece.tema_titulo || piece.nome_peca}
                  detail={piece.status_da_peca === "publicado" ? "Publicado" : piece.data_publicacao_prevista ? `Programado: ${formatDateBR(piece.data_publicacao_prevista)}` : "Sem data de publicação"}
                />
              ))}
            </div>
            <Link to={`/os/pecas?ciclo=${ciclo?.id || ""}`} className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">
              <ExternalLink className="h-4 w-4" /> Abrir entregáveis e agendar
            </Link>
          </div>
        ) : null}

        {onManualStatus ? <button type="button" disabled={saving} onClick={onManualStatus} className="mt-5 w-full rounded-xl border border-next-cyan/40 px-4 py-3 text-sm font-bold text-next-cyan">Alterar status manualmente</button> : null}
        <div className="mt-5">
          <TaskTimeTrackingPanel task={task} compact />
        </div>

        {completion.missing.length && !["briefing", "planejamento", "roteiro", "agendamento"].includes(kind) ? (
          <div className="mt-4 rounded-xl border border-orange-500/20 bg-orange-500/5 px-3 py-2 text-xs text-orange-300">
            {completion.missing.join(" · ")}
          </div>
        ) : null}
      </ModalShell>

      <OrganizarBriefingIAModal
        open={briefingModalOpen}
        mode="monthly"
        cliente={cliente}
        ciclo={ciclo}
        initialText={draft}
        autoGenerateOnOpen
        onClose={() => setBriefingModalOpen(false)}
        onSave={({ briefingFormatado, pautasSugeridas }) => {
          setDraft(briefingFormatado || draft);
          void saveBriefing(briefingFormatado || draft, pautasSugeridas || "");
        }}
      />
    </>
  );
}