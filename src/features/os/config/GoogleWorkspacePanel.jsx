import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CheckCircle2, Cloud, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { googleWorkspaceService } from "@/services/google/google-workspace.service";
import { publicUrl } from "@/lib/public-origin";

export function GoogleWorkspacePanel() {
  const { isAdmin } = useAuth();
  const [data, setData] = useState(null);
  const [options, setOptions] = useState({ calendars: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const status = await googleWorkspaceService.status();
      setData(status);
      if (status?.connection?.status === "active" && isAdmin) {
        const nextOptions = await googleWorkspaceService.listOptions().catch(() => ({ calendars: [] }));
        setOptions(nextOptions || { calendars: [] });
      }
    } catch (error) {
      toast.error(error?.message || "Não foi possível consultar o Google Workspace.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => { void load(); }, [load]);

  const connect = async () => {
    setBusy("connect");
    try {
      const redirectUri = publicUrl("/oauth/google/callback");
      const result = await googleWorkspaceService.startConnection(redirectUri);
      if (!result?.authorizationUrl) throw new Error("O Google não retornou a autorização.");
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      toast.error(error?.message || "Não foi possível iniciar a conexão Google.");
      setBusy("");
    }
  };

  const disconnect = async () => {
    if (!window.confirm("Desconectar o Google Workspace desta empresa? O Drive deixará de funcionar e a sincronização opcional da Agenda será interrompida até reconectar.")) return;
    setBusy("disconnect");
    try {
      await googleWorkspaceService.disconnect();
      setData((current) => current ? { ...current, connection: { ...(current.connection || {}), status: "inactive" } } : current);
      toast.success("Google Workspace desconectado.");
      void load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível desconectar o Google.");
    } finally {
      setBusy("");
    }
  };

  const saveSetting = async (patch) => {
    const previous = data;
    setBusy("settings");
    setData((current) => current ? {
      ...current,
      connection: { ...(current.connection || {}), ...patch },
    } : current);
    try {
      await googleWorkspaceService.updateSettings(patch);
      void load();
      toast.success("Integração Google atualizada.");
    } catch (error) {
      setData(previous);
      toast.error(error?.message || "Não foi possível atualizar a integração Google.");
    } finally {
      setBusy("");
    }
  };

  const connection = data?.connection;
  const active = connection?.status === "active";

  return (
    <section className="os-config-card mt-6 rounded-2xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400"><Cloud className="h-5 w-5" /></div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Google Workspace</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">O Google Drive é obrigatório para arquivos do Next OS. A Agenda é opcional e serve apenas para espelhar compromissos; lembretes e notificações são nativos do sistema.</p>
          </div>
        </div>
        {active ? <span className="inline-flex items-center gap-1.5 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-400"><CheckCircle2 className="h-3.5 w-3.5" /> Conectado</span> : <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-semibold text-muted-foreground">Não conectado</span>}
      </div>

      {loading && !data ? <p className="mt-5 text-sm text-muted-foreground">Verificando integração...</p> : (
        <>
          {!data?.googleAppConfigured ? <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300">Configure as credenciais OAuth do Google no backend para liberar o login por empresa.</p> : null}

          {active ? (
            <>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-background/40 p-4"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Conta Google</p><p className="mt-1 truncate text-sm font-bold text-foreground">{connection.email || connection.name || "Conta conectada"}</p></div>
                <div className="rounded-xl border border-green-500/20 bg-green-500/[0.06] p-4"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Drive · obrigatório</p><a href={connection.driveRootUrl || "#"} target="_blank" rel="noreferrer" className="mt-1 block truncate text-sm font-bold text-next-cyan">{connection.driveRootUrl ? "Abrir pasta Next OS" : "Pasta não configurada"}</a></div>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-xl border border-green-500/20 bg-green-500/10 p-3">
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground"><Cloud className="h-4 w-4" />Drive</span>
                  <span className="text-xs font-semibold text-green-400">Obrigatório</span>
                </div>
                <button type="button" disabled={!isAdmin || Boolean(busy)} onClick={() => void saveSetting({ calendarEnabled: !connection.calendarEnabled })} className={`flex items-center justify-between rounded-xl border p-3 text-left ${connection.calendarEnabled ? "border-green-500/20 bg-green-500/10" : "border-border bg-secondary/40"} disabled:opacity-50`}>
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground"><CalendarDays className="h-4 w-4" />Google Agenda</span>
                  <span className={`text-xs font-semibold ${connection.calendarEnabled ? "text-green-400" : "text-muted-foreground"}`}>{connection.calendarEnabled ? "Espelho ativo" : "Opcional"}</span>
                </button>
              </div>

              {isAdmin && connection.calendarEnabled ? (
                <div className="mt-5 max-w-md">
                  <label className="text-xs font-semibold text-muted-foreground">Calendário padrão
                    <select value={connection.calendarId || "primary"} onChange={(event) => {
                      const item = options.calendars?.find((option) => option.id === event.target.value);
                      void saveSetting({ calendarId: event.target.value, calendarName: item?.name || "" });
                    }} disabled={Boolean(busy)} className="mt-1.5 w-full rounded-xl border border-border bg-secondary px-3 py-2.5 text-sm text-foreground">
                      <option value="primary">Calendário principal</option>
                      {(options.calendars || []).filter((item) => item.id !== "primary").map((item) => <option key={item.id} value={item.id}>{item.name || item.id}</option>)}
                    </select>
                  </label>
                </div>
              ) : null}
            </>
          ) : null}

          {isAdmin ? (
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" onClick={connect} disabled={Boolean(busy) || !data?.googleAppConfigured} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{active ? "Trocar conta Google" : "Conectar Google"}</button>
              {active ? <button type="button" onClick={() => void load()} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground disabled:opacity-50"><RefreshCw className="h-4 w-4" /> Atualizar</button> : null}
              {active ? <button type="button" onClick={disconnect} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-red-500/20 px-4 py-2.5 text-sm text-red-400 disabled:opacity-50"><Unplug className="h-4 w-4" /> Desconectar</button> : null}
            </div>
          ) : <p className="mt-4 text-xs text-muted-foreground">Somente o administrador da empresa pode conectar ou trocar a conta Google.</p>}
        </>
      )}
    </section>
  );
}
