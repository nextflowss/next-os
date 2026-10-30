import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eye, EyeOff, Facebook, Instagram, Link2, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { socialPublishingService } from "@/services/social/social-publishing.service";
import { publicUrl } from "@/lib/public-origin";

export function SocialIntegrationsPanel() {
  const { isAdmin } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await socialPublishingService.status());
    } catch (error) {
      toast.error(error?.message || "Não foi possível consultar as integrações sociais.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const connect = async () => {
    setBusy("connect");
    try {
      const redirectUri = publicUrl("/oauth/meta/callback");
      const result = await socialPublishingService.startConnection(redirectUri);
      if (!result?.authorizationUrl) throw new Error("A Meta não retornou a autorização.");
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      toast.error(error?.message || "Não foi possível iniciar a conexão Meta.");
      setBusy("");
    }
  };

  const refresh = async () => {
    setBusy("refresh");
    try {
      await socialPublishingService.refreshChannels();
      toast.success("Páginas e contas do Instagram atualizadas.");
      void load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível atualizar as contas.");
    } finally {
      setBusy("");
    }
  };

  const hideChannel = async (channel) => {
    if (channel.clientId) {
      toast.error("Desvincule esta conta do cliente antes de ocultá-la.");
      return;
    }
    const previous = data;
    setBusy(`hide:${channel.id}`);
    setData((current) => current ? {
      ...current,
      channels: (current.channels || []).map((item) => item.id === channel.id ? { ...item, hidden: true } : item),
    } : current);
    try {
      await socialPublishingService.hideChannel(channel.id);
      toast.success("Conta removida da gestão. Ela continuará oculta mesmo ao atualizar as contas.");
      void load();
    } catch (error) {
      setData(previous);
      toast.error(error?.message || "Não foi possível ocultar esta conta.");
    } finally {
      setBusy("");
    }
  };

  const restoreChannel = async (channel) => {
    const previous = data;
    setBusy(`restore:${channel.id}`);
    setData((current) => current ? {
      ...current,
      channels: (current.channels || []).map((item) => item.id === channel.id ? { ...item, hidden: false } : item),
    } : current);
    try {
      await socialPublishingService.restoreChannel(channel.id);
      toast.success("Conta restaurada para a gestão.");
      void load();
    } catch (error) {
      setData(previous);
      toast.error(error?.message || "Não foi possível restaurar esta conta.");
    } finally {
      setBusy("");
    }
  };

  const disconnect = async () => {
    if (!window.confirm("Desconectar a conta Meta desta empresa? As publicações programadas deixarão de funcionar até reconectar.")) return;
    setBusy("disconnect");
    try {
      await socialPublishingService.disconnect();
      setData((current) => current ? { ...current, connection: { ...(current.connection || {}), status: "inactive" } } : current);
      toast.success("Conta Meta desconectada.");
      void load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível desconectar a Meta.");
    } finally {
      setBusy("");
    }
  };

  const connectionActive = data?.connection?.status === "active";
  const channels = data?.channels || [];
  const visibleChannels = channels.filter((item) => !item.hidden);
  const hiddenChannels = channels.filter((item) => item.hidden);
  const linked = visibleChannels.filter((item) => item.clientId).length;
  const missingMetaConfig = Array.isArray(data?.metaConfigurationMissing) ? data.metaConfigurationMissing : [];

  return (
    <section id="social-integrations" className="os-config-card mt-6 rounded-2xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400"><Link2 className="h-5 w-5" /></div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Redes sociais</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Cada empresa assinante conecta sua própria conta Meta, independente da Next Flows e das demais empresas. A equipe autorizada usa as Páginas e o Instagram vinculados sem fazer login na conta Meta do administrador.</p>
          </div>
        </div>
        {connectionActive ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-400"><CheckCircle2 className="h-3.5 w-3.5" /> Conectado</span>
        ) : (
          <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-semibold text-muted-foreground">Não conectado</span>
        )}
      </div>

      {loading && !data ? <p className="mt-5 text-sm text-muted-foreground">Verificando integração...</p> : (
        <>
          {connectionActive ? (
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-background/40 p-4"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Conta Meta</p><p className="mt-1 truncate text-sm font-bold text-foreground">{data.connection.accountName || "Conta conectada"}</p></div>
              <div className="rounded-xl border border-border bg-background/40 p-4"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Contas em gestão</p><p className="mt-1 text-2xl font-black text-foreground">{visibleChannels.length}</p>{hiddenChannels.length ? <p className="mt-1 text-[10px] text-muted-foreground">{hiddenChannels.length} oculta(s)</p> : null}</div>
              <div className="rounded-xl border border-border bg-background/40 p-4"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Vinculadas a clientes</p><p className="mt-1 text-2xl font-black text-foreground">{linked}</p></div>
            </div>
          ) : null}

          {!data?.metaAppConfigured ? (
            <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs leading-5 text-amber-300">
              A conexão Meta está bloqueada porque falta configurar {missingMetaConfig.length ? missingMetaConfig.join(" e ") : "o App ID ou o App Secret"} no backend.
            </p>
          ) : null}

          {!data?.tokenEncryptionConfigured ? (
            <div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs leading-5 text-amber-300">
              <p className="font-semibold">Proteção multiempresa pendente</p>
              <p className="mt-1">Crie o segredo <strong>NEXTOS_SOCIAL_TOKEN_KEY</strong> no Base44. Ele será usado somente para criptografar os tokens OAuth de cada empresa e ficará independente da chave secreta da Meta.</p>
              {data?.tokenEncryptionMigrationNeeded ? <p className="mt-1 text-amber-200">A conexão atual continua legível pela chave antiga. Depois de cadastrar o novo segredo, clique em <strong>Atualizar contas</strong> para migrar as credenciais automaticamente, sem reconectar a Meta.</p> : null}
            </div>
          ) : data?.tokenEncryptionMigrationNeeded ? (
            <p className="mt-4 rounded-xl border border-next-cyan/20 bg-next-cyan/5 p-3 text-xs leading-5 text-next-cyan">A nova chave de criptografia já está configurada. Clique em <strong>Atualizar contas</strong> para concluir a migração das credenciais antigas.</p>
          ) : null}

          {connectionActive && visibleChannels.length ? (
            <div className="mt-5 space-y-2">
              {visibleChannels.map((channel) => (
                <div key={channel.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/40 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground"><Facebook className="h-4 w-4 text-blue-400" /><span className="truncate">{channel.facebookPageName || "Página sem nome"}</span></div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground"><Instagram className="h-3.5 w-3.5" />{channel.instagramUsername ? `@${channel.instagramUsername.replace(/^@/, "")}` : "Sem Instagram profissional vinculado"}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${channel.clientId ? "bg-green-500/10 text-green-400" : "bg-amber-500/10 text-amber-300"}`}>{channel.clientId ? "Vinculado" : "Aguardando vínculo"}</span>
                    {isAdmin ? <button type="button" onClick={() => hideChannel(channel)} disabled={Boolean(busy) || Boolean(channel.clientId)} title={channel.clientId ? "Desvincule do cliente antes de ocultar" : "Remover esta conta da gestão"} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background/40 px-2.5 text-[11px] font-semibold text-muted-foreground transition hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"><EyeOff className="h-3.5 w-3.5" /> Ocultar</button> : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {connectionActive && hiddenChannels.length ? (
            <details className="mt-4 rounded-xl border border-border bg-background/30 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">Contas ocultas ({hiddenChannels.length})</summary>
              <p className="mt-2 text-[11px] leading-5 text-muted-foreground">Estas contas não aparecem para vínculo nem publicação e não voltam sozinhas ao usar “Atualizar contas”.</p>
              <div className="mt-3 space-y-2">{hiddenChannels.map((channel) => <div key={channel.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card px-3 py-2.5"><div className="min-w-0"><p className="truncate text-xs font-semibold text-foreground">{channel.facebookPageName || "Página sem nome"}</p><p className="mt-0.5 truncate text-[11px] text-muted-foreground">{channel.instagramUsername ? `@${channel.instagramUsername.replace(/^@/, "")}` : "Sem Instagram profissional vinculado"}</p></div>{isAdmin ? <button type="button" onClick={() => restoreChannel(channel)} disabled={Boolean(busy)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[11px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50"><Eye className="h-3.5 w-3.5" /> Restaurar</button> : null}</div>)}</div>
            </details>
          ) : null}

          {isAdmin ? (
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" onClick={connect} disabled={Boolean(busy) || !data?.metaAppConfigured || !data?.tokenEncryptionConfigured} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{connectionActive ? "Trocar / reconectar Meta" : "Conectar Meta"}</button>
              {connectionActive ? <button type="button" onClick={refresh} disabled={Boolean(busy) || !data?.tokenEncryptionConfigured} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${busy === "refresh" ? "animate-spin" : ""}`} /> Atualizar contas</button> : null}
              {connectionActive ? <button type="button" onClick={disconnect} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-red-500/20 px-4 py-2.5 text-sm text-red-400 disabled:opacity-50"><Unplug className="h-4 w-4" /> Desconectar</button> : null}
            </div>
          ) : <p className="mt-4 text-xs text-muted-foreground">Somente o administrador da empresa pode conectar ou trocar a conta Meta.</p>}
          {connectionActive ? <p className="mt-3 text-[11px] leading-5 text-muted-foreground">Nova Página/Instagram liberada para este mesmo login Meta? Use <strong>Atualizar contas</strong>. Para autenticar outro usuário Meta nesta empresa, use <strong>Trocar / reconectar Meta</strong>.</p> : null}
        </>
      )}
    </section>
  );
}
