import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Facebook, Instagram, Loader2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { socialPublishingService } from "@/services/social/social-publishing.service";

const STATUS_LABELS = {
  scheduled: "Programado",
  processing: "Processando",
  published: "Publicado",
  partial: "Publicado parcialmente",
  error: "Erro",
  cancelled: "Cancelado",
};

function initialDate(piece) {
  return piece?.data_publicacao_prevista || new Date().toISOString().slice(0, 10);
}

export function SocialPublishPanel({ piece, clientId, publicationResponsibles = [] }) {
  const { canPerform } = useAuth();
  const canPublish = canPerform("publish", "PecaConteudo");
  const [channels, setChannels] = useState([]);
  const [publications, setPublications] = useState([]);
  const [channelId, setChannelId] = useState("");
  const [networks, setNetworks] = useState(["instagram"]);
  const [date, setDate] = useState(() => initialDate(piece));
  const [time, setTime] = useState("18:00");
  const [caption, setCaption] = useState(piece?.legenda_pronta || "");
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaType, setMediaType] = useState("");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!piece?.id || !clientId) return;
    try {
      const [channelResult, publicationResult] = await Promise.all([
        socialPublishingService.listChannels(),
        socialPublishingService.listPublications({ pieceId: piece.id }),
      ]);
      const linked = (channelResult?.channels || []).filter((item) => item.clientId === clientId && item.status === "active");
      setChannels(linked);
      setPublications(publicationResult?.publications || []);
      setChannelId((current) => current || linked.find((item) => item.isDefault)?.id || linked[0]?.id || "");
    } catch (error) {
      toast.error(error?.message || "Não foi possível carregar a publicação social.");
    }
  }, [piece?.id, clientId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    setDate(initialDate(piece));
    setCaption(piece?.legenda_pronta || "");
  }, [piece?.id, piece?.data_publicacao_prevista, piece?.legenda_pronta]);

  const selectedChannel = useMemo(() => channels.find((item) => item.id === channelId) || null, [channels, channelId]);
  const activePublication = publications.find((item) => ["scheduled", "processing"].includes(item.status));
  const isApproved = piece?.status_da_peca === "aprovado";

  useEffect(() => {
    if (!selectedChannel) return;
    setNetworks((current) => {
      if (selectedChannel.instagramUserId) {
        if (current.includes("instagram")) return current;
        return ["instagram"];
      }
      return ["facebook"];
    });
  }, [selectedChannel?.id, selectedChannel?.instagramUserId]);

  const toggleNetwork = (network) => {
    setNetworks((current) => current.includes(network) ? current.filter((item) => item !== network) : [...current, network]);
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const type = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : "";
    if (!type) {
      toast.error("Use um arquivo de imagem ou vídeo.");
      event.target.value = "";
      return;
    }
    setUploading(true);
    try {
      const result = await base44.integrations.Core.UploadFile({ file });
      const url = result?.file_url || "";
      if (!url) throw new Error("O upload não retornou uma URL pública.");
      setMediaUrl(url);
      setMediaType(type);
      toast.success("Arquivo pronto para publicação.");
    } catch (error) {
      toast.error(error?.message || "Não foi possível preparar o arquivo para a Meta.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const schedule = async () => {
    if (!channelId || !networks.length || !date || !time || !mediaUrl || !mediaType) {
      toast.error("Escolha o canal, as redes, a data/hora e envie o arquivo final.");
      return;
    }
    setBusy(true);
    try {
      const scheduledAt = new Date(`${date}T${time}:00`);
      await socialPublishingService.schedulePublication({
        pieceId: piece.id,
        channelId,
        networks,
        scheduledAt: scheduledAt.toISOString(),
        caption,
        mediaUrl,
        mediaType,
      });
      toast.success("Publicação programada.");
      await load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível programar a publicação.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (publicationId) => {
    setBusy(true);
    try {
      await socialPublishingService.cancelPublication(publicationId);
      toast.success("Publicação cancelada.");
      await load();
    } catch (error) {
      toast.error(error?.message || "Não foi possível cancelar a publicação.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-next-cyan/20 bg-next-cyan/[0.04] p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-next-cyan/10 text-next-cyan"><CalendarClock className="h-4 w-4" /></div>
        <div>
          <p className="text-sm font-bold text-foreground">Publicação social</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">O destino vem do ativo Meta vinculado ao cliente. Quando houver Instagram profissional, ele é priorizado; a equipe só confirma rede, data, hora e arquivo.</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Responsável pela publicação: <span className="font-semibold text-foreground">{publicationResponsibles.length ? publicationResponsibles.join(", ") : "não definido na tarefa de publicação"}</span>.</p>
        </div>
      </div>

      {activePublication ? (
        <div className="mt-4 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-sm font-semibold text-foreground">{STATUS_LABELS[activePublication.status] || activePublication.status}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(activePublication.scheduledAt).toLocaleString("pt-BR")}</p></div>
            {canPublish ? <button type="button" onClick={() => cancel(activePublication.id)} disabled={busy} className="rounded-lg border border-red-500/20 px-3 py-1.5 text-xs text-red-400 disabled:opacity-50">Cancelar programação</button> : null}
          </div>
        </div>
      ) : !isApproved ? (
        <p className="mt-4 rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">A programação é liberada quando o cliente aprova o entregável.</p>
      ) : !channels.length ? (
        <p className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300">Este cliente ainda não possui Página/Instagram vinculados. Configure no cadastro do cliente.</p>
      ) : canPublish ? (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-muted-foreground">Destino<select value={channelId} onChange={(event) => setChannelId(event.target.value)} className="mt-1.5 w-full rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-foreground">{channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.facebookPageName}{channel.instagramUsername ? ` · @${channel.instagramUsername.replace(/^@/, "")}` : ""}</option>)}</select></label>
            <div className="text-xs font-semibold text-muted-foreground">Publicar em<div className="mt-1.5 flex gap-2"><button type="button" onClick={() => toggleNetwork("facebook")} className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs ${networks.includes("facebook") ? "border-blue-400/40 bg-blue-400/10 text-blue-300" : "border-border text-muted-foreground"}`}><Facebook className="h-4 w-4" /> Facebook</button><button type="button" disabled={!selectedChannel?.instagramUserId} onClick={() => toggleNetwork("instagram")} className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs disabled:opacity-30 ${networks.includes("instagram") ? "border-pink-400/40 bg-pink-400/10 text-pink-300" : "border-border text-muted-foreground"}`}><Instagram className="h-4 w-4" /> Instagram</button></div></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-muted-foreground">Data<input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="mt-1.5 w-full rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-foreground" /></label><label className="text-xs font-semibold text-muted-foreground">Hora<input type="time" value={time} onChange={(event) => setTime(event.target.value)} className="mt-1.5 w-full rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-foreground" /></label></div>
          <label className="block text-xs font-semibold text-muted-foreground">Legenda<textarea rows={4} value={caption} onChange={(event) => setCaption(event.target.value)} className="mt-1.5 w-full resize-none rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-foreground" /></label>
          <div className="flex flex-wrap items-center gap-3"><label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground"><UploadCloud className="h-4 w-4" />{uploading ? "Enviando..." : mediaUrl ? "Trocar arquivo" : "Enviar arquivo final"}<input type="file" accept="image/*,video/*" className="hidden" onChange={upload} disabled={uploading || busy} /></label>{mediaUrl ? <span className="text-xs font-semibold text-green-400">Arquivo pronto · {mediaType === "video" ? "vídeo" : "imagem"}</span> : null}</div>
          <button type="button" onClick={schedule} disabled={busy || uploading} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />} Programar publicação</button>
        </div>
      ) : null}

      {publications.length ? <details className="mt-4"><summary className="cursor-pointer text-xs font-semibold text-muted-foreground">Histórico de publicação ({publications.length})</summary><div className="mt-2 space-y-2">{publications.map((item) => <div key={item.id} className="rounded-lg border border-border bg-card px-3 py-2 text-xs"><div className="flex justify-between gap-3"><span className="font-semibold text-foreground">{STATUS_LABELS[item.status] || item.status}</span><span className="text-muted-foreground">{item.scheduledAt ? new Date(item.scheduledAt).toLocaleString("pt-BR") : ""}</span></div>{item.lastError ? <p className="mt-1 text-red-400">{item.lastError}</p> : null}</div>)}</div></details> : null}
    </section>
  );
}
