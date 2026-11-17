import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { Clock3, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { agencyHoursService } from "@/services/config/agency-hours.service";

const DAYS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

export function AgencyHoursPanel() {
  const { empresaId, switchingWorkspace } = useAuth();
  const activeCompany = useRef(empresaId);
  activeCompany.current = empresaId;
  const [hours, setHours] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    setHours(null);
    setLoading(true);
    setLoadError("");
    agencyHoursService.get(empresaId).then((value) => {
      if (active) { setHours(value); setLoadError(""); }
    }).catch((error) => {
      if (active) setLoadError(error?.message || "Não foi possível consultar os horários.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [empresaId]);

  const setDay = (index, field, value) => {
    setHours((current) => {
      if (!current) return current;
      return {
        ...current,
        days: current.days.map((day, itemIndex) =>
          index === itemIndex ? { ...day, [field]: value } : day),
      };
    });
  };

  const save = async () => {
    if (!hours || saving || switchingWorkspace) return;
    const companyAtSave = empresaId;
    setSaving(true);
    try {
      const updated = await agencyHoursService.save(hours, companyAtSave);
      if (activeCompany.current === companyAtSave) {
        setHours(updated);
        toast.success("Horário da agência atualizado.");
      }
    } catch (error) {
      toast.error(error?.message || "Não foi possível salvar os horários.");
    } finally { setSaving(false); }
  };

  return (
    <section className="os-config-card mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6" aria-labelledby="agency-hours-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="agency-hours-title" className="flex items-center gap-2 text-lg font-bold text-foreground">
            <Clock3 className="h-5 w-5 text-next-cyan" /> Horário de funcionamento da agência
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
            Define quando o Next OS pode enviar notificações operacionais à equipe e aos clientes.
            Os avisos acumulados aguardam o próximo expediente.
          </p>
        </div>
        <button type="button" onClick={() => void save()} disabled={loading || saving || switchingWorkspace || !hours}
          className="inline-flex items-center gap-2 rounded-xl bg-next-cyan px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {saving ? "Salvando..." : "Salvar horários"}
        </button>
      </div>
      {loading ? <p className="mt-4 text-sm text-muted-foreground">Carregando horários...</p>
        : loadError ? <p role="alert" className="mt-4 text-sm text-amber-400">{loadError}</p>
          : hours?.days ? (
            <div className="mt-5 grid gap-2">
              {hours.days.map((day, index) => (
                <div key={DAYS[index]} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background/35 p-3 sm:gap-4">
                  <label className="flex min-w-[155px] flex-1 items-center gap-2 text-sm font-semibold text-foreground">
                    <input type="checkbox" checked={day.enabled} disabled={saving}
                      onChange={(event) => setDay(index, "enabled", event.target.checked)}
                      className="h-4 w-4 accent-cyan-500" />
                    {DAYS[index]}
                  </label>
                  {day.enabled ? (
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-muted-foreground" htmlFor={`agency-open-${index}`}>Das</label>
                      <input id={`agency-open-${index}`} type="time" value={day.start} disabled={saving}
                        onChange={(event) => setDay(index, "start", event.target.value)}
                        className="rounded-lg border border-border bg-card px-2 py-2 text-sm text-foreground" />
                      <label className="text-xs text-muted-foreground" htmlFor={`agency-close-${index}`}>às</label>
                      <input id={`agency-close-${index}`} type="time" value={day.end} disabled={saving}
                        onChange={(event) => setDay(index, "end", event.target.value)}
                        className="rounded-lg border border-border bg-card px-2 py-2 text-sm text-foreground" />
                    </div>
                  ) : <span className="text-xs text-muted-foreground">Fechado</span>}
                </div>
              ))}
            </div>
          ) : null}
      <p className="mt-4 text-xs leading-5 text-muted-foreground">
        Horário de referência: Brasília/São Luís (America/Fortaleza). Feriados já cadastrados continuam respeitados.
        Cobranças seguem separadamente a janela restrita de segunda a sexta, 8h às 18h, e sua régua de vencimento.
        Conversas iniciadas espontaneamente pelo usuário não são bloqueadas por esta configuração.
      </p>
    </section>
  );
}
