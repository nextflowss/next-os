import { useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { authorizedDataService } from "@/services/access/access.service";
import { criarTarefa } from "@/commands/producao/tarefa.commands";
import { unwrapCommandResult } from "@/services/core/command-result";
import { ResponsibleUserSelect } from "@/components/os/ResponsibleUserSelect";
import { formatDateBR } from "@/lib/date-format";
import { productionStateService } from "@/services/producao/production-state.service";
import { clientDisplayName } from "@/lib/client-display";

const inputClass = "w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-next-pink/50";

function taskResponsibleNames(task, directory = []) {
  const ids = Array.isArray(task?.responsaveis_ids) && task.responsaveis_ids.length
    ? task.responsaveis_ids
    : [task?.responsavel_id].filter(Boolean);
  const names = ids.map((id) => directory.find((profile) => profile.id === id)?.nome || String(id)).filter(Boolean);
  if (names.length) return [...new Set(names)];
  return task?.responsavel ? [String(task.responsavel)] : [];
}

function isoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function mondayOf(date = new Date()) {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  const day = d.getDay();
  d.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
  return d;
}

export function WeeklyTaskAgenda({ agenda = [], tarefas = [], clientes = [], ciclos = [], projetos = [], responsibleDirectory = [], onEdit, onCreate, createLabel = "Nova tarefa agendada" }) {
  const [weekOffset, setWeekOffset] = useState(0);
  const days = useMemo(() => {
    const start = mondayOf();
    start.setDate(start.getDate() + weekOffset * 7);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return date;
    });
  }, [weekOffset]);

  const activeAgenda = agenda.filter((item) => item.status !== "cancelado" && item.arquivado !== true);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
        <div>
          <div className="flex items-center gap-2"><CalendarDays className="h-5 w-5 text-next-pink" /><h2 className="font-bold text-foreground">Agenda da semana</h2></div>
          <p className="mt-1 text-xs text-muted-foreground">Gravações, reuniões, visitas e outros compromissos operacionais.</p>
        </div>
        <div className="flex items-center gap-2">
          {onCreate ? <button type="button" onClick={onCreate} className="inline-flex items-center gap-1.5 rounded-lg bg-next-pink px-3 py-2 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" /> {createLabel}</button> : null}
          <button type="button" onClick={() => setWeekOffset((value) => value - 1)} className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" onClick={() => setWeekOffset(0)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground">Hoje</button>
          <button type="button" onClick={() => setWeekOffset((value) => value + 1)} className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-7">
        {days.map((day) => {
          const key = isoDate(day);
          const events = activeAgenda.filter((item) => item.data === key).sort((a, b) => String(a.hora_inicio || "").localeCompare(String(b.hora_inicio || "")));
          return (
            <section key={key} className="min-h-40 rounded-2xl border border-border bg-card p-3">
              <div className="mb-3 border-b border-border pb-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{day.toLocaleDateString("pt-BR", { weekday: "short" })}</p>
                <p className="text-sm font-bold text-foreground">{day.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}</p>
              </div>
              <div className="space-y-2">
                {events.length ? events.map((event) => {
                  const cliente = clientes.find((item) => item.id === event.cliente_id);
                  const ciclo = ciclos.find((item) => item.id === event.ciclo_mensal_id);
                  const projeto = projetos.find((item) => item.id === event.projeto_id);
                  const linkedTask = tarefas.find((item) => item.id === event.tarefa_id) || null;
                  const responsibleNames = linkedTask
                    ? taskResponsibleNames(linkedTask, responsibleDirectory)
                    : event.responsavel_id
                      ? [responsibleDirectory.find((profile) => profile.id === event.responsavel_id)?.nome || event.responsavel_id]
                      : [];
                  return (
                    <button key={event.id} type="button" onClick={() => onEdit(event)} className="w-full rounded-xl border border-next-cyan/20 bg-next-cyan/5 p-2.5 text-left hover:border-next-cyan/40">
                      <p className="text-xs font-bold text-foreground">{event.hora_inicio}{event.hora_fim ? `–${event.hora_fim}` : ""}</p>
                      <p className="mt-1 text-xs font-semibold text-next-cyan">{event.titulo}</p>
                      {cliente ? <p className="mt-1 text-[10px] text-muted-foreground">{clientDisplayName(cliente)}</p> : null}
                      {ciclo?.nome_ciclo || projeto?.nome_projeto ? <p className="mt-0.5 text-[10px] text-muted-foreground/80">{ciclo?.nome_ciclo || projeto?.nome_projeto}</p> : null}
                      {responsibleNames.length ? <p className="mt-1 text-[10px] font-semibold text-foreground/80">Responsável: {responsibleNames.join(", ")}</p> : null}
                      {event.local ? <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground"><MapPin className="h-3 w-3" />{event.local}</p> : null}
                    </button>
                  );
                }) : <p className="text-xs text-muted-foreground/60">Sem agenda</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function AgendaTaskModal({ task, event, cliente, ciclos = [], projetos = [], clientes = [], responsibleDirectory = [], open, onClose, onSaved, manualAgenda, internalOnly = false }) {
  // Never fall through to legacy task creation if a signed capability is
  // removed while the internal form is open.
  const isInternal = !task?.id && !event?.id && (internalOnly || Boolean(manualAgenda?.projectId && manualAgenda?.profileId));
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const createdTaskRef = useRef(null);
  const saveIntentRef = useRef(null);
  const internalProfileRef = useRef(isInternal ? manualAgenda?.profileId : null);
  const [form, setForm] = useState(() => ({
    titulo: isInternal ? "" : event?.titulo || task?.titulo || `Gravação · ${clientDisplayName(cliente)}`,
    tipo: isInternal ? "reuniao" : event?.tipo || task?.tipo || "gravacao",
    contexto_tipo: isInternal ? "projeto" : event?.ciclo_mensal_id || task?.ciclo_mensal_id ? "ciclo" : event?.projeto_id || task?.projeto_id ? "projeto" : "ciclo",
    contexto_id: isInternal ? "" : event?.ciclo_mensal_id || task?.ciclo_mensal_id || event?.projeto_id || task?.projeto_id || "",
    responsavel_id: isInternal ? "" : task?.responsavel_id || event?.responsavel_id || "",
    prioridade: task?.prioridade || "normal",
    data: event?.data || task?.prazo || "",
    hora_inicio: event?.hora_inicio || "09:00",
    hora_fim: event?.hora_fim || "",
    local: event?.local || "",
    observacoes: event?.observacoes || "",
    status: event?.status || "agendado",
  }));
  const initialFormRef = useRef(form);
  if (!open) return null;

  const isStandalone = !isInternal && !task?.id && !event?.id;
  const selectedCycle = form.contexto_tipo === "ciclo" ? ciclos.find((item) => item.id === form.contexto_id) : null;
  const approvedProjects = isInternal && manualAgenda?.projectId && manualAgenda?.profileId
    && manualAgenda.profileId === internalProfileRef.current
    ? new Set(Array.isArray(manualAgenda.projectIds) ? manualAgenda.projectIds : [manualAgenda.projectId])
    : new Set();
  const eligibleInternalProjects = projetos.filter(item => approvedProjects.has(item.id) && item.cliente_id && item.arquivado !== true);
  const firstAvailableProject = eligibleInternalProjects.find(item => item.id === manualAgenda?.projectId) ?? eligibleInternalProjects[0];
  // Resolve the visible default after the project read. Once the user explicitly
  // chooses, a changed authorization must not silently switch the destination.
  const internalProjectId = form.contexto_id || firstAvailableProject?.id || "";
  const selectedInternalProject = eligibleInternalProjects.find(item => item.id === internalProjectId);
  const selectedProject = isInternal ? selectedInternalProject
    : form.contexto_tipo === "projeto" ? projetos.find((item) => item.id === form.contexto_id) : null;
  const validInternalProject = !isInternal || Boolean(selectedInternalProject);
  const showInternalProjectSelect = isInternal && (eligibleInternalProjects.length > 1
    || Boolean(internalProjectId && !selectedInternalProject && eligibleInternalProjects.length));
  const set = (key, value) => setForm((current) => ({
    ...current,
    // Editing pins the displayed context so a later grant/list refresh does not move the draft.
    ...(isInternal && !current.contexto_id && internalProjectId ? { contexto_id: internalProjectId } : {}),
    [key]: value,
  }));
  const contextClient = clientes.find((item) => item.id === (selectedCycle?.cliente_id || selectedProject?.cliente_id)) || cliente;
  const linkedResponsibleNames = task
    ? taskResponsibleNames(task, responsibleDirectory)
    : event?.responsavel_id
      ? [responsibleDirectory.find((profile) => profile.id === event.responsavel_id)?.nome || event.responsavel_id]
      : [];
  const save = async () => {
    if (savingRef.current || !validInternalProject || !form.titulo || !form.data || !form.hora_inicio || (isStandalone && (!form.contexto_id || !form.responsavel_id))) return;
    savingRef.current = true;
    setSaving(true);
    try {
      let linkedTask = task || createdTaskRef.current || null;
      if (isStandalone && !linkedTask?.id) {
        linkedTask = unwrapCommandResult(await criarTarefa({
          titulo: form.titulo,
          cliente_id: contextClient?.id || "",
          ciclo_mensal_id: form.contexto_tipo === "ciclo" ? form.contexto_id : "",
          projeto_id: form.contexto_tipo === "projeto" ? form.contexto_id : "",
          tipo: ["gravacao", "publicacao", "outro"].includes(form.tipo) ? form.tipo : "outro",
          responsavel_id: form.responsavel_id,
          responsaveis_ids: [form.responsavel_id],
          prazo: form.data,
          prioridade: form.prioridade,
          status: "pendente",
          concluida: false,
          descricao: form.observacoes || "",
        }, { deferProductionSync: true }));
        createdTaskRef.current = linkedTask;
      }
      const { contexto_tipo: _contextoTipo, contexto_id: _contextoId, prioridade: _prioridade, responsavel_id: _responsavelId, ...agendaForm } = form;
      const today = new Date().toISOString().slice(0, 10);
      const rescheduledToFuture = Boolean(event?.id && agendaForm.data && agendaForm.data > today && agendaForm.data !== event?.data);
      const data = {
        ...agendaForm,
        ...(rescheduledToFuture ? { status: "agendado" } : {}),
        cliente_id: isInternal ? selectedProject.cliente_id : linkedTask?.cliente_id || contextClient?.id || event?.cliente_id || "",
        ciclo_mensal_id: linkedTask?.ciclo_mensal_id || event?.ciclo_mensal_id || "",
        projeto_id: isInternal ? selectedProject.id : linkedTask?.projeto_id || event?.projeto_id || "",
        tarefa_id: event?.tarefa_id || linkedTask?.id || "",
        responsavel_id: isInternal ? manualAgenda.profileId : linkedTask?.responsavel_id || form.responsavel_id || event?.responsavel_id || "",
      };
      const editable = new Set(["titulo", "tipo", "data", "hora_inicio", "hora_fim", "local", "observacoes", "status"]);
      const operationData = event?.id ? Object.fromEntries(Object.entries(data).filter(([field, value]) =>
        editable.has(field) && String(value ?? "") !== String(initialFormRef.current[field] ?? ""))) : data;
      if (event?.id && rescheduledToFuture) operationData.status = "agendado";
      if (event?.id && !Object.keys(operationData).length) { onClose(); return; }
      const intent = JSON.stringify([event?.id || "new", operationData]);
      if (saveIntentRef.current?.intent !== intent) saveIntentRef.current = {
        intent, commandId: `${isInternal ? 'agenda-local' : 'agenda'}:${globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)}`,
      };
      const savedAgenda = await authorizedDataService.command("Agenda", event?.id ? "update" : "create", {
        ...(event?.id ? { id: event.id } : {}), data: operationData, commandId: saveIntentRef.current.commandId,
      });
      if (!savedAgenda?.id) throw new Error("O servidor não confirmou o agendamento. Tente novamente.");
      // Google synchronization belongs to the backend. The task page owns
      // auto-completion; calling both again here caused duplicate operations.
      if (data.ciclo_mensal_id) {
        void productionStateService.recalculateCycle(data.ciclo_mensal_id, { reason: "agenda_updated" }).catch(() => {
          toast.warning("Agenda salva, mas o status automático do ciclo será recalculado na próxima atualização.");
        });
      }
      // Atualize apenas o evento recém-salvo, sem buscar sete entidades.
      // Recarregamentos globais simultâneos podem restaurar dados antigos na tela.
      onSaved?.({ agenda: savedAgenda, task: isStandalone ? linkedTask : null, previousId: event?.id || "" });
      toast.success(isInternal ? "Compromisso salvo no Next OS." : event?.id ? "Agendamento atualizado." : isStandalone ? "Tarefa e agendamento criados." : "Nova data adicionada à agenda.");
      onClose();
    } catch (error) {
      toast.error(error?.message || "Não foi possível salvar o agendamento.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="mx-auto my-4 max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-6 touch-pan-y" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between"><div><h2 className="text-xl font-black text-foreground">{isInternal ? "Novo compromisso interno" : event?.id ? "Editar agendamento" : isStandalone ? "Nova tarefa agendada" : "Adicionar nova data"}</h2>{(contextClient || cliente) ? <p className="text-sm text-muted-foreground">{clientDisplayName(contextClient || cliente)}</p> : null}</div><button type="button" onClick={onClose}><X className="h-5 w-5 text-muted-foreground" /></button></div>
        <div className="space-y-3">
          {showInternalProjectSelect ? <label className="block text-xs uppercase tracking-wider text-muted-foreground">
            Projeto<select value={selectedInternalProject?.id || ""} onChange={(event) => set("contexto_id", event.target.value)} className={`${inputClass} mt-1`}>
              {!selectedInternalProject ? <option value="" disabled>Selecione um projeto autorizado</option> : null}
              {eligibleInternalProjects.map(item => <option key={item.id} value={item.id}>{item.nome_projeto || item.titulo || "Projeto vinculado"}</option>)}
            </select>
          </label> : null}
          {isInternal ? <div className="text-sm text-muted-foreground">
            {validInternalProject ? <>Projeto: {selectedProject.nome_projeto || selectedProject.titulo || "Projeto vinculado"}. Salvo somente no Next OS, sem tarefa ou sincronização externa.</> : "Projeto indisponível. Atualize a página antes de agendar."}
          </div> : null}
          {isStandalone ? <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs uppercase tracking-wider text-muted-foreground">Vincular a<select value={form.contexto_tipo} onChange={(e) => setForm((current) => ({ ...current, contexto_tipo: e.target.value, contexto_id: "" }))} className={`${inputClass} mt-1`}><option value="ciclo">Ciclo mensal</option><option value="projeto">Projeto</option></select></label>
            <label className="block text-xs uppercase tracking-wider text-muted-foreground">{form.contexto_tipo === "ciclo" ? "Ciclo" : "Projeto"}<select value={form.contexto_id} onChange={(e) => set("contexto_id", e.target.value)} className={`${inputClass} mt-1`}><option value="">Selecionar...</option>{form.contexto_tipo === "ciclo" ? ciclos.map((item) => <option key={item.id} value={item.id}>{item.nome_ciclo}</option>) : projetos.map((item) => <option key={item.id} value={item.id}>{item.nome_projeto}</option>)}</select></label>
          </div> : null}
          <label className="block text-xs uppercase tracking-wider text-muted-foreground">Título<input value={form.titulo} onChange={(e) => set("titulo", e.target.value)} className={`${inputClass} mt-1`} /></label>
          {isStandalone ? <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block text-xs uppercase tracking-wider text-muted-foreground">Tipo<select value={form.tipo} onChange={(e) => set("tipo", e.target.value)} className={`${inputClass} mt-1`}><option value="gravacao">Gravação</option><option value="publicacao">Publicação</option><option value="reuniao">Reunião</option><option value="visita">Visita</option><option value="outro">Outro</option></select></label><label className="block text-xs uppercase tracking-wider text-muted-foreground">Prioridade<select value={form.prioridade} onChange={(e) => set("prioridade", e.target.value)} className={`${inputClass} mt-1`}><option value="baixa">Baixa</option><option value="normal">Normal</option><option value="alta">Alta</option><option value="urgente">Urgente</option></select></label></div> : null}
          {isStandalone ? <div><p className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">Responsável *</p><ResponsibleUserSelect resource="Tarefa" value={form.responsavel_id} onChange={(value) => set("responsavel_id", value)} required /></div> : linkedResponsibleNames.length ? <div className="rounded-xl border border-border bg-secondary px-4 py-3"><p className="text-xs uppercase tracking-wider text-muted-foreground">Responsável da tarefa</p><p className="mt-1 text-sm font-semibold text-foreground">{linkedResponsibleNames.join(", ")}</p><p className="mt-1 text-xs text-muted-foreground">Altere o responsável na tarefa vinculada para manter a Agenda e a operação do Next OS consistentes.</p></div> : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs uppercase tracking-wider text-muted-foreground">Data<input type="date" value={form.data} onChange={(e) => set("data", e.target.value)} className={`${inputClass} mt-1`} /></label>
            <label className="block text-xs uppercase tracking-wider text-muted-foreground">Início<input type="time" value={form.hora_inicio} onChange={(e) => set("hora_inicio", e.target.value)} className={`${inputClass} mt-1`} /></label>
            <label className="block text-xs uppercase tracking-wider text-muted-foreground">Fim<input type="time" value={form.hora_fim} onChange={(e) => set("hora_fim", e.target.value)} className={`${inputClass} mt-1`} /></label>
          </div>
          <label className="block text-xs uppercase tracking-wider text-muted-foreground">Local / endereço<input value={form.local} onChange={(e) => set("local", e.target.value)} className={`${inputClass} mt-1`} /></label>
          <label className="block text-xs uppercase tracking-wider text-muted-foreground">Observações<textarea rows={3} value={form.observacoes} onChange={(e) => set("observacoes", e.target.value)} className={`${inputClass} mt-1 resize-none`} /></label>
          {event?.id ? <label className="block text-xs uppercase tracking-wider text-muted-foreground">Status<select value={form.status} onChange={(e) => set("status", e.target.value)} className={`${inputClass} mt-1`}><option value="agendado">Agendado</option><option value="realizado">Realizado</option><option value="cancelado">Cancelado</option></select></label> : null}
        </div>
        <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={onClose} className="rounded-xl border border-border px-4 py-2.5 text-sm text-muted-foreground">Cancelar</button><button type="button" onClick={save} disabled={saving || !validInternalProject || !form.titulo || !form.data || !form.hora_inicio || (isStandalone && (!form.contexto_id || !form.responsavel_id))} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Salvando..." : isInternal ? "Salvar compromisso" : event?.id ? "Salvar alterações" : isStandalone ? "Criar tarefa e agendar" : "Adicionar nova data"}</button></div>
      </div>
    </div>
  );
}

export function agendaSummary(event) {
  if (!event) return "Agendar";
  return `${formatDateBR(event.data)} · ${event.hora_inicio}${event.hora_fim ? `–${event.hora_fim}` : ""}`;
}
