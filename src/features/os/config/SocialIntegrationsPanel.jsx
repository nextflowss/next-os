import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Facebook, Instagram, Link2, RefreshCw, Unplug } from "lucide-react";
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
      await load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível atualizar as contas.");
    } finally {
      setBusy("");
    }
  };

  const disconnect = async () => {
    if (!window.confirm("Desconectar a conta Meta desta empresa? As publicações programadas deixarão de funcionar até reconectar.")) return;
    setBusy("disconnect");
    try {
      await socialPublishingService.disconnect();
      toast.success("Conta Meta desconectada.");
      await load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível desconectar a Meta.");
    } finally {
      setBusy("");
    }
  };

  const connectionActive = data?.connection?.status === "active";
  const channels = data?.channels || [];
  const linked = channels.filter((item) => item.clientId).length;
  const missingMetaConfig = Array.isArray(data?.metaConfigurationMissing) ? data.metaConfigurationMissing : [];

  return (
    <section className="os-config-card mt-6 rounded-2xl border border-border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400"><Link2 className="h-5 w-5" /></div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Redes sociais</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">Conecte a conta Meta desta empresa. O Next OS lista as Páginas administradas e permite vincular cada Página/Instagram ao cliente correto.</p>
          </div>
        </div>
        {connectionActive ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-400"><CheckCircle2 className="h-3.5 w-3.5" /> Conectado</span>
        ) : (
          <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-semibold text-muted-foreground">Não conectado</span>
        )}
      </div>

      {loading ? <p className="mt-5 text-sm text-muted-foreground">Verificando integração...</p> : (
        <>
          {connectionActive ? (
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-background/40 p-4"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Conta Meta</p><p className="mt-1 truncate text-sm font-bold text-foreground">{data.connection.accountName || "Conta conectada"}</p></div>
              <div className="rounded-xl border border-border bg-background/40 p-4"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Páginas encontradas</p><p className="mt-1 text-2xl font-black text-foreground">{channels.length}</p></div>
              <div className="rounded-xl border border-border bg-background/40 p-4"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Vinculadas a clientes</p><p className="mt-1 text-2xl font-black text-foreground">{linked}</p></div>
            </div>
          ) : null}

          {!data?.metaAppConfigured ? (
            <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs leading-5 text-amber-300">
              A conexão Meta está bloqueada porque falta configurar {missingMetaConfig.length ? missingMetaConfig.join(" e ") : "o App ID ou o App Secret"} no backend.
            </p>
          ) : null}

          {connectionActive && channels.length ? (
            <div className="mt-5 space-y-2">
              {channels.map((channel) => (
                <div key={channel.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/40 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground"><Facebook className="h-4 w-4 text-blue-400" /><span className="truncate">{channel.facebookPageName || "Página sem nome"}</span></div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground"><Instagram className="h-3.5 w-3.5" />{channel.instagramUsername ? `@${channel.instagramUsername.replace(/^@/, "")}` : "Sem Instagram profissional vinculado"}</div>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${channel.clientId ? "bg-green-500/10 text-green-400" : "bg-amber-500/10 text-amber-300"}`}>{channel.clientId ? "Vinculado" : "Aguardando vínculo"}</span>
                </div>
              ))}
            </div>
          ) : null}

          {isAdmin ? (
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" onClick={connect} disabled={Boolean(busy) || !data?.metaAppConfigured} className="rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{connectionActive ? "Reconectar Meta" : "Conectar Meta"}</button>
              {connectionActive ? <button type="button" onClick={refresh} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-border bg-secondary px-4 py-2.5 text-sm text-foreground disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${busy === "refresh" ? "animate-spin" : ""}`} /> Atualizar páginas</button> : null}
              {connectionActive ? <button type="button" onClick={disconnect} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-xl border border-red-500/20 px-4 py-2.5 text-sm text-red-400 disabled:opacity-50"><Unplug className="h-4 w-4" /> Desconectar</button> : null}
            </div>
          ) : <p className="mt-4 text-xs text-muted-foreground">Somente o administrador da empresa pode conectar ou trocar a conta Meta.</p>}
        </>
      )}
    </section>
  );
}
