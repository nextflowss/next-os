import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Clock3, Loader2, Pencil, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { authorizedDataService } from "@/services/access/access.service";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { formatTrackedMinutes } from "@/features/os/dashboard/time-performance";
import { formControlClassName } from "@/components/shared/FormField";

function localInputDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function localDateTimeToIso(date, time) {
  if (!date || !time) return "";
  const value = new Date(`${date}T${time}:00`);
  return Number.isFinite(value.getTime()) ? value.toISOString() : "";
}

function datePart(value) {
  const date = new Date(String(value || ""));
  return Number.isFinite(date.getTime()) ? localInputDate(date) : "";
}

function timePart(value) {
  const date = new Date(String(value || ""));
  if (!Number.isFinite(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function timeLabel(value) {
  const date = new Date(String(value || ""));
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function newForm() {
  return { data_referencia: localInputDate(), inicio: "", fim: "", observacao: "" };
}

export function TaskTimeTrackingPanel({ task, compact = false }) {
  const { canPerform, isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const canRead = canPerform("read", "ApontamentoHora");
  const canCreate = canPerform("create", "ApontamentoHora");
  const canUpdate = canPerform("update", "ApontamentoHora");
  const canArchive = canPerform("archive", "ApontamentoHora");
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [editingId, setEditingId] = useState("");
  const [form, setForm] = useState(newForm);

  const totalMinutes = useMemo(
    () => entries.reduce((sum, entry) => sum + Math.max(0, Number(entry?.duracao_minutos || 0)), 0),
    [entries],
  );
  const estimatedMinutes = Number(task?.estimativa_horas || 0) > 0
    ? Math.round(Number(task.estimativa_horas) * 60)
    : 0;

  const load = async () => {
    if (!task?.id || !canRead) {
      setEntries([]);
      return;
    }
    setLoading(true);
    try {
      const result = await authorizedDataService.listTimeEntries({ taskId: task.id });
      setEntries(result.records || []);
    } catch (error) {
      setEntries([]);
      toast.error(error?.message || "Não foi possível carregar as horas registradas.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [task?.id, canRead]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!task?.id || !canRead) return null;

  const resetForm = () => {
    setEditingId("");
    setForm(newForm());
  };

  const save = async () => {
    if (savingRef.current || saving || (!editingId && !canCreate) || (editingId && !canUpdate)) return;
    if (!form.data_referencia || !form.inicio || !form.fim) {
      toast.error("Informe data, início e fim do período trabalhado.");
      return;
    }
    const start = localDateTimeToIso(form.data_referencia, form.inicio);
    const end = localDateTimeToIso(form.data_referencia, form.fim);
    if (!start || !end) {
      toast.error("Horário inválido.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      await authorizedDataService.saveTimeEntry({
        ...(editingId ? { id: editingId } : {}),
        data: {
          tarefa_id: task.id,
          data_referencia: form.data_referencia,
          inicio_em: start,
          fim_em: end,
          observacao: form.observacao || "",
        },
      });
      resetForm();
      await load();
      await queryClient.invalidateQueries({ queryKey: [...nextOsKeys.all, "apontamentos-hora"] });
      toast.success(editingId ? "Apontamento atualizado." : "Horas registradas.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível salvar as horas.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const edit = (entry) => {
    setEditingId(entry.id);
    setForm({
      data_referencia: entry.data_referencia || datePart(entry.inicio_em),
      inicio: timePart(entry.inicio_em),
      fim: timePart(entry.fim_em),
      observacao: entry.observacao || "",
    });
  };

  const archive = async (entry) => {
    if (!canArchive || savingRef.current || saving || !entry?.id) return;
    if (!window.confirm("Remover este apontamento de horas?")) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await authorizedDataService.archiveTimeEntry(entry.id);
      if (editingId === entry.id) resetForm();
      await load();
      await queryClient.invalidateQueries({ queryKey: [...nextOsKeys.all, "apontamentos-hora"] });
      toast.success("Apontamento removido.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível remover o apontamento.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <section className={`rounded-xl border border-next-cyan/15 bg-next-cyan/[0.035] ${compact ? "p-3" : "p-4"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><Clock3 className="h-4 w-4 text-next-cyan" /><p className="text-sm font-bold text-foreground">Tempo trabalhado</p></div>
          <p className="mt-1 text-xs text-muted-foreground">Períodos reais ficam separados da estimativa da tarefa e mantêm histórico por usuário.</p>
        </div>
        <div className="text-right">
          <p className="text-base font-black text-next-cyan">{formatTrackedMinutes(totalMinutes)}</p>
          <p className="text-[10px] text-muted-foreground">realizado{estimatedMinutes ? ` · ${formatTrackedMinutes(estimatedMinutes)} estimado` : " · sem estimativa"}</p>
        </div>
      </div>

      {(canCreate || editingId) ? <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <label className="col-span-2 md:col-span-1"><span className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Data</span><input type="date" value={form.data_referencia} onChange={(e) => setForm((current) => ({ ...current, data_referencia: e.target.value }))} className={formControlClassName} /></label>
        <label><span className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Início</span><input type="time" value={form.inicio} onChange={(e) => setForm((current) => ({ ...current, inicio: e.target.value }))} className={formControlClassName} /></label>
        <label><span className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Fim</span><input type="time" value={form.fim} onChange={(e) => setForm((current) => ({ ...current, fim: e.target.value }))} className={formControlClassName} /></label>
        <div className="col-span-2 md:col-span-1 flex items-end gap-2">
          <button type="button" onClick={() => void save()} disabled={saving || !form.inicio || !form.fim} className="h-10 flex-1 rounded-lg bg-next-cyan px-3 text-xs font-bold text-black disabled:opacity-50">{saving ? "Salvando..." : editingId ? "Salvar ajuste" : "Registrar"}</button>
          {editingId ? <button type="button" aria-label="Cancelar edição do apontamento" onClick={resetForm} className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground"><X className="h-4 w-4" /></button> : null}
        </div>
        <label className="col-span-2 md:col-span-4"><span className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">Observação</span><input value={form.observacao} maxLength={1000} onChange={(e) => setForm((current) => ({ ...current, observacao: e.target.value }))} placeholder="Ex.: ajustes finais e exportação" className={formControlClassName} /></label>
      </div> : null}

      <div className="mt-3 space-y-2">
        {loading ? <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando apontamentos...</div> : entries.length ? entries.map((entry) => (
          <div key={entry.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card/70 px-3 py-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground">{formatTrackedMinutes(entry.duracao_minutos)} · {entry.data_referencia ? new Date(`${entry.data_referencia}T12:00:00`).toLocaleDateString("pt-BR") : "—"} · {timeLabel(entry.inicio_em)}–{timeLabel(entry.fim_em)}</p>
              <p className="truncate text-[10px] text-muted-foreground">{isAdmin ? `${entry.usuario_nome_snapshot || "Usuário"}${entry.observacao ? " · " : ""}` : ""}{entry.observacao || "Sem observação"}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {canUpdate ? <button type="button" aria-label="Editar apontamento" onClick={() => edit(entry)} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button> : null}
              {canArchive ? <button type="button" aria-label="Remover apontamento" onClick={() => void archive(entry)} className="flex h-8 w-8 items-center justify-center rounded-lg text-red-400 hover:bg-red-500/10"><Trash2 className="h-3.5 w-3.5" /></button> : null}
            </div>
          </div>
        )) : <p className="py-2 text-xs text-muted-foreground">Nenhuma hora registrada nesta tarefa.</p>}
      </div>
    </section>
  );
}
