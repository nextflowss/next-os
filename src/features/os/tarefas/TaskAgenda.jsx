import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, X } from "lucide-react";
import { toast } from "sonner";
import { authorizedDataService } from "@/services/access/access.service";
import { formatDateBR } from "@/lib/date-format";

const inputClass = "w-full bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-next-pink/50";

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

export function WeeklyTaskAgenda({ agenda = [], clientes = [], onEdit }) {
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
                  return (
                    <button key={event.id} type="button" onClick={() => onEdit(event)} className="w-full rounded-xl border border-next-cyan/20 bg-next-cyan/5 p-2.5 text-left hover:border-next-cyan/40">
                      <p className="text-xs font-bold text-foreground">{event.hora_inicio}{event.hora_fim ? `–${event.hora_fim}` : ""}</p>
                      <p className="mt-1 text-xs font-semibold text-next-cyan">{event.titulo}</p>
                      {cliente?.nome ? <p className="mt-1 text-[10px] text-muted-foreground">{cliente.nome}</p> : null}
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

export function AgendaTaskModal({ task, event, cliente, open, onClose, onSaved }) {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(() => ({
    titulo: event?.titulo || `Gravação · ${cliente?.nome || task?.titulo || "Cliente"}`,
    tipo: event?.tipo || "gravacao",
    data: event?.data || task?.prazo || "",
    hora_inicio: event?.hora_inicio || "09:00",
    hora_fim: event?.hora_fim || "",
    local: event?.local || "",
    observacoes: event?.observacoes || "",
    status: event?.status || "agendado",
  }));
  if (!open) return null;

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const save = async () => {
    if (!form.titulo || !form.data || !form.hora_inicio) return;
    setSaving(true);
    try {
      const data = {
        ...form,
        cliente_id: task?.cliente_id || cliente?.id || event?.cliente_id || "",
        ciclo_mensal_id: task?.ciclo_mensal_id || event?.ciclo_mensal_id || "",
        projeto_id: task?.projeto_id || event?.projeto_id || "",
        tarefa_id: task?.id || event?.tarefa_id || "",
        responsavel_id: task?.responsavel_id || event?.responsavel_id || "",
      };
      if (event?.id) await authorizedDataService.command("Agenda", "update", { id: event.id, data });
      else await authorizedDataService.command("Agenda", "create", { data });
      toast.success(event?.id ? "Agendamento atualizado." : "Agendamento criado.");
      await onSaved();
      onClose();
    } catch (error) {
      toast.error(error?.message || "Não foi possível salvar o agendamento.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between"><div><h2 className="text-xl font-black text-foreground">{event?.id ? "Editar agendamento" : "Agendar compromisso"}</h2>{cliente?.nome ? <p className="text-sm text-muted-foreground">{cliente.nome}</p> : null}</div><button type="button" onClick={onClose}><X className="h-5 w-5 text-muted-foreground" /></button></div>
        <div className="space-y-3">
          <label className="block text-xs uppercase tracking-wider text-muted-foreground">Título<input value={form.titulo} onChange={(e) => set("titulo", e.target.value)} className={`${inputClass} mt-1`} /></label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs uppercase tracking-wider text-muted-foreground">Data<input type="date" value={form.data} onChange={(e) => set("data", e.target.value)} className={`${inputClass} mt-1`} /></label>
            <label className="block text-xs uppercase tracking-wider text-muted-foreground">Início<input type="time" value={form.hora_inicio} onChange={(e) => set("hora_inicio", e.target.value)} className={`${inputClass} mt-1`} /></label>
            <label className="block text-xs uppercase tracking-wider text-muted-foreground">Fim<input type="time" value={form.hora_fim} onChange={(e) => set("hora_fim", e.target.value)} className={`${inputClass} mt-1`} /></label>
          </div>
          <label className="block text-xs uppercase tracking-wider text-muted-foreground">Local / endereço<input value={form.local} onChange={(e) => set("local", e.target.value)} className={`${inputClass} mt-1`} /></label>
          <label className="block text-xs uppercase tracking-wider text-muted-foreground">Observações<textarea rows={3} value={form.observacoes} onChange={(e) => set("observacoes", e.target.value)} className={`${inputClass} mt-1 resize-none`} /></label>
          {event?.id ? <label className="block text-xs uppercase tracking-wider text-muted-foreground">Status<select value={form.status} onChange={(e) => set("status", e.target.value)} className={`${inputClass} mt-1`}><option value="agendado">Agendado</option><option value="realizado">Realizado</option><option value="cancelado">Cancelado</option></select></label> : null}
        </div>
        <div className="mt-6 flex justify-end gap-3"><button type="button" onClick={onClose} className="rounded-xl border border-border px-4 py-2.5 text-sm text-muted-foreground">Cancelar</button><button type="button" onClick={save} disabled={saving || !form.titulo || !form.data || !form.hora_inicio} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Salvando..." : "Salvar agendamento"}</button></div>
      </div>
    </div>
  );
}

export function agendaSummary(event) {
  if (!event) return "Agendar";
  return `${formatDateBR(event.data)} · ${event.hora_inicio}${event.hora_fim ? `–${event.hora_fim}` : ""}`;
}
