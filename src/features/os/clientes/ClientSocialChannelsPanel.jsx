import { useCallback, useEffect, useMemo, useState } from "react";
import { Facebook, Instagram, Link2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { socialPublishingService } from "@/services/social/social-publishing.service";

export function ClientSocialChannelsPanel({ clientId }) {
  const { canPerform } = useAuth();
  const canUpdate = canPerform("update", "Cliente");
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    try {
      const result = await socialPublishingService.listChannels();
      setChannels(result?.channels || []);
    } catch (error) {
      toast.error(error?.message || "Não foi possível carregar os canais sociais.");
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => { void load(); }, [load]);
  const linked = useMemo(() => channels.filter((item) => item.clientId === clientId), [channels, clientId]);
  const available = useMemo(() => channels.filter((item) => !item.clientId && item.status === "active"), [channels]);

  const link = async (channelId) => {
    const previous = channels;
    const makeDefault = linked.length === 0;
    setBusyId(channelId);
    setChannels((current) => current.map((channel) => channel.id === channelId
      ? { ...channel, clientId, isDefault: makeDefault }
      : channel));
    try {
      await socialPublishingService.linkChannel(channelId, clientId, makeDefault);
      toast.success("Canal vinculado ao cliente.");
      void load();
    } catch (error) {
      setChannels(previous);
      toast.error(error?.message || "Não foi possível vincular o canal.");
    } finally {
      setBusyId("");
    }
  };

  const unlink = async (channelId) => {
    const previous = channels;
    setBusyId(channelId);
    setChannels((current) => current.map((channel) => channel.id === channelId
      ? { ...channel, clientId: "", isDefault: false }
      : channel));
    try {
      await socialPublishingService.unlinkChannel(channelId);
      toast.success("Canal desvinculado.");
      void load();
    } catch (error) {
      setChannels(previous);
      toast.error(error?.message || "Não foi possível desvincular o canal.");
    } finally {
      setBusyId("");
    }
  };

  const Channel = ({ channel, linkedToClient }) => (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/40 p-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground"><Facebook className="h-4 w-4 text-blue-400" /><span className="truncate">{channel.facebookPageName}</span>{channel.isDefault ? <span className="rounded-full bg-next-pink/10 px-2 py-0.5 text-[10px] text-next-pink">Padrão</span> : null}</div>
        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground"><Instagram className="h-3.5 w-3.5" />{channel.instagramUsername ? `@${channel.instagramUsername.replace(/^@/, "")}` : "Sem Instagram profissional"}</div>
      </div>
      {canUpdate ? linkedToClient ? (
        <button type="button" onClick={() => unlink(channel.id)} disabled={busyId === channel.id} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"><Unlink className="h-3.5 w-3.5" /> Desvincular</button>
      ) : (
        <button type="button" onClick={() => link(channel.id)} disabled={busyId === channel.id} className="inline-flex items-center gap-1.5 rounded-lg bg-next-pink px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"><Link2 className="h-3.5 w-3.5" /> Vincular</button>
      ) : null}
    </div>
  );

  return (
    <div className="rounded-2xl border border-border bg-secondary/50 p-4">
      <div className="mb-3">
        <p className="text-sm font-semibold text-foreground">Redes sociais do cliente</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">Vincule a Página/Instagram correto. Os entregáveis deste cliente usarão esse destino na programação de publicação.</p>
      </div>
      {loading && channels.length === 0 ? <p className="text-xs text-muted-foreground">Carregando canais...</p> : (
        <div className="space-y-3">
          {linked.length ? <div className="space-y-2">{linked.map((channel) => <Channel key={channel.id} channel={channel} linkedToClient />)}</div> : <p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">Nenhuma rede vinculada a este cliente.</p>}
          {available.length && canUpdate ? <details className="rounded-xl border border-border bg-card p-3"><summary className="cursor-pointer text-xs font-semibold text-next-cyan">Vincular outro canal ({available.length})</summary><div className="mt-3 space-y-2">{available.map((channel) => <Channel key={channel.id} channel={channel} linkedToClient={false} />)}</div></details> : null}
          {!channels.length ? <p className="text-xs text-amber-300">Conecte a conta Meta em Configurações → Redes sociais para listar as Páginas disponíveis.</p> : null}
        </div>
      )}
    </div>
  );
}
