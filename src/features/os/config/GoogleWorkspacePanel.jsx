import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CheckCircle2, Cloud, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { googleWorkspaceService } from "@/services/google/google-workspace.service";
import { publicUrl } from "@/lib/public-origin";
import { copyTextToClipboard } from "@/lib/clipboard";

export function GoogleWorkspacePanel() {
  const { isAdmin, isPlatformAdmin } = useAuth();
  const [data, setData] = useState(null);
  const [options, setOptions] = useState({ calendars: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [permissionReport, setPermissionReport] = useState(null);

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
    if (!window.confirm("Sair da conta Google desta empresa? Os envios ao Drive e a Agenda ficarão pausados até conectar uma conta. Os arquivos antigos não serão apagados, mas conectar outro Google não transfere automaticamente arquivos ou permissões da conta anterior.")) return;
    setBusy("disconnect");
    try {
      await googleWorkspaceService.disconnect();
      setData((current) => current ? { ...current, connection: { ...(current.connection || {}), status: "revoked" } } : current);
      toast.success("Você saiu da conta Google desta empresa.");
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

  const syncPermissions = async (preview = false) => {
    if(busy || !isAdmin || !preview && !window.confirm("Liberar por link apenas as pastas de entregáveis, takes e roteiros cliente confirmados? Materiais internos não serão liberados."))return;
    setBusy(preview?"permission-preview":"permissions");
    const report={preview,done:0,total:0,confirmed:0,released:0,would_release:0,review:0,error:0,withoutStructure:0,issues:[]};
    try{
      const inventory=await googleWorkspaceService.listPublicDriveContexts();
      if(!Array.isArray(inventory?.contexts)||!inventory.empresaId)throw Error("Inventário não confirmado.");
      report.total=inventory.contexts.length;
      report.withoutStructure=Number(inventory.withoutStructure||0);
      setPermissionReport({...report,issues:[...report.issues]});
      for(const item of inventory.contexts){
        try{
          const response=await googleWorkspaceService.syncPublicDriveContext(inventory.empresaId,item.kind,item.id,preview);
          if(!response?.ok||!Array.isArray(response.results)||Boolean(response.preview)!==preview)throw Error("Resultado não confirmado.");
          for(const result of response.results){
            if(["confirmed","released","would_release","review","error"].includes(result.state))report[result.state]++;
            if(["review","error"].includes(result.state))report.issues.push(item.label+" · "+result.label+": "+(result.reason||"Revisar"));
          }
          if(!preview&&!response.auditRecorded){report.error++;report.issues.push(item.label+": auditoria não confirmada.");}
        }catch{report.error++;report.issues.push(item.label+": não foi possível confirmar a sincronização.");}
        report.done++;
        setPermissionReport({...report,issues:[...report.issues]});
      }
      if(report.review||report.error||report.withoutStructure)toast.warning(preview?"Inspeção concluída com itens para revisar.":"Sincronização concluída com itens para revisar.");
      else toast.success(preview?"Inspeção concluída. Nenhum compartilhamento foi alterado.":"Acessos atuais confirmados.");
    }catch(error){toast.error(error?.message||"Não foi possível iniciar a sincronização.");}
    finally{setBusy("");}
  };

  const connection = data?.connection;
  const active = connection?.status === "active";
  const expired = ["expired", "error"].includes(connection?.status);
  const oauthRedirectUri = data?.oauthRedirectUri || publicUrl("/oauth/google/callback");
  const copyOAuthRedirect = async () => {
    if (await copyTextToClipboard(oauthRedirectUri)) toast.success("URL de retorno copiada.");
    else toast.error("Não foi possível copiar a URL.");
  };

  return (
    <section id="google-workspace" className="os-config-card mt-6 rounded-2xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400"><Cloud className="h-5 w-5" /></div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Google Workspace</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Cada empresa conecta sua própria conta Google. A equipe autorizada usa o Drive da empresa pelo Next OS, sem precisar entrar no Gmail conectado. A Agenda é opcional.</p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">O Drive organiza arquivos operacionais e a Agenda sincroniza compromissos quando habilitada. <a href="/next-os/privacidade.html" target="_blank" rel="noreferrer" className="font-semibold text-next-cyan underline underline-offset-4">Como utilizamos dados do Google</a>.</p>
          </div>
        </div>
        {active ? <span className="inline-flex items-center gap-1.5 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-400"><CheckCircle2 className="h-3.5 w-3.5" /> Conectado</span> : <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-semibold text-muted-foreground">{expired ? "Reconexão necessária" : "Não conectado"}</span>}
      </div>

      {loading && !data ? <p className="mt-5 text-sm text-muted-foreground">Verificando integração...</p> : (
        <>
          {!data?.googleAppConfigured ? <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300">A configuração OAuth da plataforma está incompleta. Informe o suporte da Next OS.</p> : null}
          {expired ? <p role="status" className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/[0.05] p-3 text-xs leading-5 text-amber-200">A conexão Google desta empresa precisa de uma nova autorização. {isAdmin ? "Clique em Conectar Google e escolha a conta desejada." : "Solicite uma nova conexão ao administrador desta empresa."} Os arquivos anteriores não foram excluídos.</p> : null}
          {connection?.email ? <p className="mt-3 break-all text-xs text-muted-foreground">Última conta Google vinculada a esta empresa: <strong className="text-foreground">{connection.email}</strong></p> : null}
          {isPlatformAdmin && data?.googleAppConfigured ? (
            <div className="mt-4 rounded-xl border border-border bg-secondary/30 p-3">
              <p className="text-xs font-semibold text-foreground">Configuração OAuth da plataforma · Google Cloud</p>
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">Configure esta URI nos endereços de redirecionamento autorizados do cliente OAuth Web. É a mesma URI para todos os assinantes, mas cada empresa mantém sua própria conta, autorização e arquivos.</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input aria-label="URI de retorno Google OAuth" readOnly value={oauthRedirectUri} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground" />
                <button type="button" onClick={() => void copyOAuthRedirect()} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground">Copiar URI</button>
              </div>
              {data?.oauthClientId ? <p className="mt-2 break-all text-[10px] text-muted-foreground">Cliente OAuth Web: {data.oauthClientId}</p> : null}
              <p className="mt-2 text-[11px] text-muted-foreground">Erro 400 redirect_uri_mismatch: cadastre a URI acima neste cliente OAuth Web do <a className="underline underline-offset-2 text-next-cyan" href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">Google Cloud Console</a>. Uma única configuração atende a todos os assinantes; cada um autoriza sua própria conta. Para uso comercial, verifique também a publicação OAuth em Produção e a eventual verificação dos escopos.</p>
            </div>
          ) : null}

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

          {isAdmin && active ? (
            <div className="mt-5 rounded-xl border border-border bg-background/40 p-4">
              <h3 className="text-sm font-bold text-foreground">Permissões do Drive</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">Regulariza todos os ciclos e projetos existentes por link de leitor. Não cria pastas, não altera contratos e não abre materiais internos. Mantenha esta tela aberta durante a execução.</p>
              <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={Boolean(busy)} onClick={()=>void syncPermissions(true)} className="rounded-xl border border-border px-4 py-2.5 text-sm font-bold text-foreground disabled:opacity-50">{busy==="permission-preview"?"Inspecionando…":"Inspecionar compartilhamento"}</button>
              <button type="button" disabled={Boolean(busy)} onClick={()=>void syncPermissions(false)} className=" rounded-xl bg-next-cyan px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50">{busy==="permissions"?"Sincronizando permissões…":"Sincronizar permissões do Drive"}</button></div>
              {permissionReport ? <div role="status" className="mt-3 space-y-2 text-xs text-muted-foreground">
                <p>{permissionReport.done}/{permissionReport.total} contextos consultados · {permissionReport.confirmed} com acesso atual · {permissionReport.preview?`${permissionReport.would_release} mudanças previstas`:`${permissionReport.released} regularizados`} · {permissionReport.review} revisões · {permissionReport.error} erros</p>
                <p>Acesso atual não garante que o link sobreviva à retirada de acesso de uma pasta acima.</p>
                {permissionReport.withoutStructure>0?<p>{permissionReport.withoutStructure} contextos sem estrutura cadastrada.</p>:null}
                {permissionReport.issues.length>0?<details><summary className="cursor-pointer font-semibold">Ver itens que precisam de revisão</summary><ul className="mt-2 list-disc space-y-1 pl-4">{permissionReport.issues.map((message,index)=><li key={index}>{message}</li>)}</ul></details>:null}
              </div>:null}
            </div>
          ):null}
          {isAdmin ? (
            <div className="mt-5 flex flex-wrap gap-2">
              {active ? (
                <button type="button" onClick={disconnect} disabled={Boolean(busy)}
                  className="inline-flex items-center gap-2 rounded-xl border border-red-500/20 bg-secondary px-4 py-2.5 text-sm font-semibold text-red-400 disabled:opacity-50">
                  <LogOut className="h-4 w-4" /> Sair do Google
                </button>
              ) : (
                <button type="button" onClick={connect} disabled={Boolean(busy) || !data?.googleAppConfigured}
                  className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                  Conectar Google
                </button>
              )}
            </div>
          ) : <p className="mt-4 text-xs text-muted-foreground">Somente o administrador da empresa pode conectar ou sair da conta Google.</p>}
        </>
      )}
    </section>
  );
}
