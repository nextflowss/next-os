import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, FileImage, FolderOpen, Loader2, MessageSquareText, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import { formatDateBR } from "@/lib/date-format";

const STATUS_CLASS = {
  aprovado: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  publicado: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
  aguardando_aprovacao: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  producao: "border-next-pink/20 bg-next-pink/10 text-next-pink",
  cancelado: "border-border bg-secondary text-muted-foreground",
};

const GROUP_ORDER = ["Reels", "Storytelling", "Vídeos", "Carrosséis", "Artes estáticas", "Stories", "Fotos", "Criativos de campanha", "Outros entregáveis"];

function deliverableGroupLabel(item) {
  const type = String(item?.type || "").toLowerCase();
  const name = String(item?.name || "").toLowerCase();
  if (type === "storytelling" || name.includes("storytelling")) return "Storytelling";
  if (type === "reels") return "Reels";
  if (["video_curto", "video_institucional"].includes(type)) return "Vídeos";
  if (type === "carrossel") return "Carrosséis";
  if (type === "arte_estatica") return "Artes estáticas";
  if (type === "stories") return "Stories";
  if (type === "foto") return "Fotos";
  if (type === "criativo_campanha") return "Criativos de campanha";
  return "Outros entregáveis";
}

function fileKind(file = {}) {
  const mime = String(file?.mimeType || "").toLowerCase();
  const name = String(file?.name || "").toLowerCase();
  if (mime.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(name)) return "video";
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name)) return "image";
  return "file";
}

function fileBaseName(value = "") {
  return String(value || "").replace(/\.[a-z0-9]{2,5}$/i, "").trim();
}

function normalizeContentName(value = "") {
  return fileBaseName(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(arquivo|final|video|imagem|slide|pagina|page)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function drivePreviewUrl(value = "", { autoplay = false } = {}) {
  const url = String(value || "");
  const match = url.match(/\/file\/d\/([^/?#]+)/i);
  if (!match?.[1]) return url;
  const params = new URLSearchParams();
  if (autoplay) params.set("autoplay", "1");
  params.set("rm", "minimal");
  const query = params.toString();
  return "https://drive.google.com/file/d/" + match[1] + "/preview" + (query ? "?" + query : "");
}

function directVideoUrl(pieceId = "", portalToken = "", mode = "media") {
  const id = String(pieceId || "").trim();
  const token = String(portalToken || "").trim();
  if (!id || !token) return "";
  const params = new URLSearchParams({ token, pieceId: id });
  if (mode && mode !== "media") params.set("mode", mode);
  return `/functions/cycleMedia?${params.toString()}`;
}

function secureThumbnailUrl(pieceId = "", portalToken = "") {
  return directVideoUrl(pieceId, portalToken, "thumbnail");
}

function buildFileCollections(files = [], deliverables = []) {
  const pieces = Array.isArray(deliverables) ? deliverables : [];
  const byId = new Map(pieces.map((piece, index) => [String(piece.id || ""), { piece, index }]));
  const normalized = pieces.map((piece, index) => ({ piece, index, key: normalizeContentName(piece.name) }));
  const collections = new Map();

  const matchPiece = (file) => {
    const direct = byId.get(String(file?.pieceId || ""));
    if (direct) return direct;
    const candidates = [file?.category, fileBaseName(file?.name)].map(normalizeContentName).filter(Boolean);
    return normalized.find((entry) => entry.key && candidates.some((candidate) => candidate === entry.key || candidate.startsWith(entry.key) || entry.key.startsWith(candidate))) || null;
  };

  for (const file of Array.isArray(files) ? files : []) {
    const matched = matchPiece(file);
    if (!matched?.piece?.id) continue;
    const pieceId = String(matched.piece.id);
    if (!collections.has(pieceId)) {
      collections.set(pieceId, {
        piece: matched.piece,
        files: [],
        folderUrl: file?.parentFolderUrl || "",
      });
    }
    const collection = collections.get(pieceId);
    collection.files.push(file);
    if (!collection.folderUrl && file?.parentFolderUrl) collection.folderUrl = file.parentFolderUrl;
  }

  return collections;
}

function pieceFallbackFile(piece = {}) {
  if (!piece?.finalUrl) return null;
  const video = ["reels", "video_curto", "storytelling", "video_institucional", "criativo_campanha", "stories"].includes(String(piece.type || ""));
  return {
    id: "piece:" + piece.id,
    name: piece.title || piece.name || "Conteúdo",
    url: piece.finalUrl,
    mimeType: video ? "video/mp4" : "application/octet-stream",
    thumbnailUrl: "",
  };
}

function PreviewThumb({ piece, files = [], loading = false, onOpen, portalToken = "" }) {
  const warmMedia = () => {
    const url = directVideoUrl(piece?.id, portalToken);
    if (!url || typeof fetch !== "function") return;
    void fetch(url, { method: "HEAD", cache: "no-store", credentials: "same-origin" }).catch(() => undefined);
  };
  const visualFiles = files.filter((file) => ["video", "image"].includes(fileKind(file)));
  const first = visualFiles[0] || files[0] || pieceFallbackFile(piece);

  if (loading && !first) {
    return <div className="h-[74px] w-[100px] shrink-0 animate-pulse rounded-xl bg-foreground/[0.06] sm:h-20 sm:w-28" />;
  }

  if (!first) {
    return (
      <div className="flex h-[74px] w-[100px] shrink-0 items-center justify-center rounded-xl border border-border/70 bg-background/45 text-muted-foreground/55 sm:h-20 sm:w-28">
        <FileImage className="h-5 w-5" />
      </div>
    );
  }

  const carousel = piece?.type === "carrossel" && visualFiles.length > 1;
  if (carousel) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={"Visualizar " + (piece.title || piece.name || "carrossel")}
        className="grid h-[74px] w-[100px] shrink-0 grid-cols-2 gap-1 overflow-hidden rounded-xl border border-border/70 bg-background/50 p-1 sm:h-20 sm:w-28"
      >
        {visualFiles.slice(0, 4).map((file, index) => (
          <span key={file.id || index} className="relative overflow-hidden rounded-md bg-foreground/[0.05]">
            {file.thumbnailUrl ? <img src={file.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center"><FileImage className="h-3 w-3 text-muted-foreground" /></span>}
            <span className="absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[7px] font-bold text-white">{index + 1}</span>
          </span>
        ))}
      </button>
    );
  }

  return (
    <button
      type="button"
      onPointerDown={warmMedia}
      onPointerEnter={warmMedia}
      onClick={onOpen}
      aria-label={"Visualizar " + (piece.title || piece.name || "conteúdo")}
      className="group relative h-[74px] w-[100px] shrink-0 overflow-hidden rounded-xl border border-border/70 bg-background/50 sm:h-20 sm:w-28"
    >
      <div className="absolute inset-0 flex items-center justify-center text-muted-foreground/55">
        <FileImage className="h-5 w-5" />
      </div>
      <img src={secureThumbnailUrl(piece?.id, portalToken) || first.thumbnailUrl || ""} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={(event) => { if (first.thumbnailUrl && event.currentTarget.src !== first.thumbnailUrl) event.currentTarget.src = first.thumbnailUrl; else event.currentTarget.style.display = "none"; }} />
      <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
      {fileKind(first) === "video" ? (
        <span className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white">
          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
        </span>
      ) : null}
    </button>
  );
}

function formatPlayerTime(value) {
  const seconds = Math.max(0, Math.floor(Number(value || 0)));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function InlineVideoPlayer({ file, pieceId, portalToken }) {
  const videoRef = useRef(null);
  const mediaUrl = directVideoUrl(pieceId, portalToken);
  const posterUrl = secureThumbnailUrl(pieceId, portalToken) || file.thumbnailUrl || "";
  const [playerState, setPlayerState] = useState("loading");
  const [muted, setMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !mediaUrl) return undefined;
    let cancelled = false;
    const startedAt = performance.now();

    setErrorMessage("");
    setPlayerState("loading");
    video.muted = true;
    setMuted(true);

    const slowLoadTimer = window.setTimeout(() => {
      if (!cancelled && video.currentTime <= 0 && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        setPlayerState("loading");
        setErrorMessage("Ainda carregando o vídeo...");
      }
    }, 8000);

    let frameRequestId = 0;

    const confirmRealPlayback = () => {
      if (cancelled) return;
      const mediaTime = Number(video.currentTime || 0);
      if (mediaTime > 0.03 && !video.paused && !video.ended) {
        setCurrentTime(mediaTime);
        setPlayerState("playing");
        setErrorMessage("");
        return;
      }

      if (typeof video.requestVideoFrameCallback === "function") {
        frameRequestId = video.requestVideoFrameCallback((_now, metadata) => {
          const presentedTime = Number(metadata?.mediaTime || video.currentTime || 0);
          if (!cancelled && presentedTime > 0.03 && !video.paused && !video.ended) {
            setCurrentTime(presentedTime);
            setPlayerState("playing");
            setErrorMessage("");
          } else if (!cancelled && !video.paused && !video.ended) {
            confirmRealPlayback();
          }
        });
      }
    };

    const start = async () => {
      try {
        video.muted = false;
        setMuted(false);
        await video.play();
        if (!cancelled) confirmRealPlayback();
      } catch (error) {
        if (cancelled) return;
        try {
          video.muted = true;
          setMuted(true);
          await video.play();
          if (!cancelled) confirmRealPlayback();
        } catch (fallbackError) {
          if (cancelled) return;
          if (fallbackError?.name === "NotAllowedError" || error?.name === "NotAllowedError") {
            setPlayerState("blocked");
            setErrorMessage("Toque no vídeo para iniciar.");
          } else if (performance.now() - startedAt > 750) {
            setPlayerState("loading");
          }
        }
      }
    };
    void start();

    return () => {
      cancelled = true;
      window.clearTimeout(slowLoadTimer);
      if (frameRequestId && typeof video.cancelVideoFrameCallback === "function") {
        video.cancelVideoFrameCallback(frameRequestId);
      }
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch {
        // Cleanup best effort.
      }
    };
  }, [mediaUrl, retryKey]);

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      try {
        setPlayerState("loading");
        await video.play();
        setErrorMessage("");
      } catch (error) {
        setPlayerState("blocked");
        setErrorMessage(error?.name === "NotAllowedError" ? "Toque novamente para iniciar." : "Não foi possível iniciar o vídeo.");
      }
    } else {
      video.pause();
      setPlayerState("paused");
    }
  };

  const toggleMuted = (event) => {
    event.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  const seek = (event) => {
    event.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    const next = Number(event.target.value || 0);
    video.currentTime = next;
    setCurrentTime(next);
  };

  const retry = (event) => {
    event.stopPropagation();
    setErrorMessage("");
    setCurrentTime(0);
    setDuration(0);
    setPlayerState("loading");
    setRetryKey((value) => value + 1);
  };

  const playing = playerState === "playing";
  const loading = playerState === "loading";

  return (
    <div className="relative h-full w-full bg-black" onClick={() => void togglePlayback()}>
      <video
        key={retryKey}
        ref={videoRef}
        src={mediaUrl}
        poster={posterUrl || undefined}
        autoPlay
        muted={muted}
        playsInline
        preload="metadata"
        controls={false}
        className="h-full w-full object-contain"
        onCanPlay={() => {
          setErrorMessage("");
        }}
        onPlaying={() => {
          setErrorMessage("");
          if ((videoRef.current?.currentTime || 0) <= 0.03) setPlayerState("loading");
        }}
        onPlay={() => {
          if ((videoRef.current?.currentTime || 0) <= 0.03) setPlayerState("loading");
        }}
        onPause={() => setPlayerState((state) => state === "ended" ? state : "paused")}
        onEnded={() => setPlayerState("ended")}
        onWaiting={() => setPlayerState((state) => state === "error" ? state : "loading")}
        onTimeUpdate={(event) => {
          const next = event.currentTarget.currentTime || 0;
          setCurrentTime(next);
          if (next > 0.03 && !event.currentTarget.paused && !event.currentTarget.ended) {
            setPlayerState("playing");
            setErrorMessage("");
          }
        }}
        onLoadedMetadata={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
        onError={(event) => {
          const code = event.currentTarget.error?.code;
          setPlayerState("error");
          setErrorMessage(code === 4 ? "Formato de vídeo não suportado neste navegador." : "Não foi possível carregar este vídeo.");
        }}
      />

      {loading ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
          {posterUrl ? <img src={posterUrl} alt="" className="absolute inset-0 h-full w-full object-contain opacity-85" /> : null}
          <div className="relative z-10 flex flex-col items-center gap-2 rounded-xl bg-black/45 px-3 py-2.5 backdrop-blur-sm">
            <span className="h-7 w-7 animate-spin rounded-full border-2 border-white/25 border-t-white" />
            {errorMessage ? <span className="text-[10px] font-semibold text-white/80">{errorMessage}</span> : null}
          </div>
        </div>
      ) : null}

      {playerState === "error" ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 px-5 text-center">
          <div className="max-w-xs rounded-2xl border border-white/10 bg-black/65 px-5 py-4 text-white backdrop-blur-sm">
            <p className="text-sm font-bold">Não foi possível reproduzir agora.</p>
            <p className="mt-1 text-xs leading-5 text-white/65">{errorMessage}</p>
            <button type="button" onClick={retry} className="mt-3 min-h-10 rounded-xl bg-white px-4 py-2 text-xs font-black text-black">
              Tentar novamente
            </button>
          </div>
        </div>
      ) : null}

      {!playing && !loading && playerState !== "error" ? (
        <span className="pointer-events-none absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm">
          <Play className="ml-1 h-6 w-6 fill-current" />
        </span>
      ) : null}

      <button
        type="button"
        onClick={toggleMuted}
        className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/90 backdrop-blur-sm"
        aria-label={muted ? "Ativar som" : "Silenciar"}
      >
        {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </button>

      {playerState !== "error" ? (
        <div className="absolute inset-x-3 bottom-3 rounded-xl bg-black/38 px-3 py-2 backdrop-blur-sm" onClick={(event) => event.stopPropagation()}>
          <input
            type="range"
            min="0"
            max={duration || 0}
            step="0.05"
            value={Math.min(currentTime, duration || 0)}
            onChange={seek}
            onPointerDown={(event) => event.stopPropagation()}
            className="h-1 w-full cursor-pointer accent-white"
            aria-label="Posição do vídeo"
          />
          <div className="mt-1.5 flex items-center justify-between text-[10px] font-semibold text-white/80">
            <span className="inline-flex items-center gap-1.5">{playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3 fill-current" />}{playing ? "Reproduzindo" : "Pausado"}</span>
            <span>{formatPlayerTime(currentTime)} / {formatPlayerTime(duration)}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Viewer({ piece, files = [], portalToken = "", onClose }) {
  const fallback = pieceFallbackFile(piece);
  const items = files.length ? files : fallback ? [fallback] : [];
  const [index, setIndex] = useState(0);
  const selected = items[index] || null;
  const selectedIsVideo = selected ? fileKind(selected) === "video" : false;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/92 p-0 backdrop-blur-sm sm:p-5" role="dialog" aria-modal="true">
      <div className="flex h-full w-full flex-col overflow-hidden bg-[#09090b] sm:h-auto sm:max-h-[94vh] sm:max-w-4xl sm:rounded-2xl sm:border sm:border-white/10">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <p className="line-clamp-1 text-sm font-black text-white">{piece?.title || piece?.name || "Conteúdo"}</p>
          <button type="button" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/70" aria-label="Fechar visualização">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center bg-black px-0 py-0 sm:px-4 sm:py-4">
          {selected ? (
            <div className={`relative w-full overflow-hidden bg-black sm:rounded-xl ${selectedIsVideo ? "mx-auto h-[calc(100dvh-65px)] max-w-[460px] sm:h-[76vh] sm:max-h-[820px]" : "h-full min-h-[70vh] sm:h-[76vh]"}`}>
              {selectedIsVideo ? (
                <InlineVideoPlayer file={selected} pieceId={piece?.id} portalToken={portalToken} />
              ) : (
                <iframe
                  key={selected.id || selected.url}
                  title={selected.name || piece?.name || "Conteúdo"}
                  src={drivePreviewUrl(selected.url)}
                  className="absolute inset-0 h-full w-full border-0"
                  allow="fullscreen"
                  allowFullScreen
                />
              )}
            </div>
          ) : (
            <div className="flex h-full min-h-[70vh] items-center justify-center px-6 text-center text-sm text-white/55">
              Este conteúdo ainda não possui arquivo final disponível.
            </div>
          )}
        </div>

        {items.length > 1 ? (
          <div className="flex gap-2 overflow-x-auto border-t border-white/10 p-3">
            {items.map((file, itemIndex) => (
              <button
                type="button"
                key={file.id || itemIndex}
                onClick={() => setIndex(itemIndex)}
                className={"relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border " + (index === itemIndex ? "border-next-pink" : "border-white/10")}
              >
                {file.thumbnailUrl ? <img src={file.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center"><FileImage className="h-4 w-4 text-white/45" /></span>}
                <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[8px] font-bold text-white">{itemIndex + 1}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function CycleClientFileGallery({ files = [], deliverables = [], folderUrl = "", loading = false, portalToken = "", onClientAction }) {
  const [viewerPieceId, setViewerPieceId] = useState("");
  const [feedbackPieceId, setFeedbackPieceId] = useState("");
  const [feedbackText, setFeedbackText] = useState("");
  const [busyId, setBusyId] = useState("");
  const [actionError, setActionError] = useState("");

  const collections = useMemo(() => buildFileCollections(files, deliverables), [files, deliverables]);
  const groups = useMemo(() => Object.entries((Array.isArray(deliverables) ? deliverables : []).reduce((acc, piece) => {
    const label = deliverableGroupLabel(piece);
    if (!acc[label]) acc[label] = [];
    acc[label].push(piece);
    return acc;
  }, {})).sort(([left], [right]) => GROUP_ORDER.indexOf(left) - GROUP_ORDER.indexOf(right)), [deliverables]);

  const viewerPiece = deliverables.find((piece) => String(piece.id) === viewerPieceId) || null;
  const viewerFiles = viewerPiece ? (collections.get(String(viewerPiece.id))?.files || []) : [];

  const executeAction = async (operation, pieceId, comment = "") => {
    if (typeof onClientAction !== "function") return;
    setBusyId(pieceId);
    setActionError("");
    try {
      await onClientAction(operation, pieceId, comment);
      setFeedbackPieceId("");
      setFeedbackText("");
    } catch (error) {
      setActionError(error?.message || "Não foi possível concluir esta ação agora.");
    } finally {
      setBusyId("");
    }
  };

  return (
    <>
      <section className="mb-6">
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-next-pink">Produção</p>
            <h2 className="mt-1 text-xl font-black">Entregáveis</h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {folderUrl ? (
              <a href={folderUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-next-pink px-3 py-2 text-[11px] font-bold text-white">
                Abrir pasta <ExternalLink className="h-3 w-3" />
              </a>
            ) : null}
          </div>
        </div>

        <div className="space-y-4">
          {groups.map(([groupLabel, items]) => {
            const completed = items.filter((item) => ["aprovado", "publicado"].includes(item.statusKey)).length;
            return (
              <div key={groupLabel} className="rounded-2xl border border-border/70 bg-card/[0.58] p-3 sm:p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-black">{groupLabel}</h3>
                  <span className="text-[10px] font-semibold text-muted-foreground">{completed}/{items.length}</span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {items.map((piece) => {
                    const collection = collections.get(String(piece.id)) || null;
                    const pieceFiles = collection?.files || [];
                    const hasContent = Boolean(pieceFiles.length || piece.finalUrl);
                    const waiting = piece.statusKey === "aguardando_aprovacao";
                    const published = piece.statusKey === "publicado";

                    return (
                      <article key={piece.id} className="overflow-hidden rounded-xl border border-border/80 bg-background/[0.34]">
                        <div className="flex min-w-0 gap-3 p-3">
                          <PreviewThumb piece={piece} files={pieceFiles} loading={loading} portalToken={portalToken} onOpen={() => hasContent && setViewerPieceId(String(piece.id))} />

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <h4 className="line-clamp-2 text-sm font-black leading-5 text-foreground">{piece.title || piece.name}</h4>
                              <span className={"shrink-0 rounded-full border px-2 py-1 text-[9px] font-semibold " + (STATUS_CLASS[piece.statusKey] || "border-border text-muted-foreground")}>{piece.status}</span>
                            </div>

                            {published ? (
                              <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
                                {piece.channel ? <span>{piece.channel}</span> : null}
                                {piece.publicationDate ? <span>Publicado: {formatDateBR(piece.publicationDate)}</span> : null}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        {waiting ? (
                          <div className="border-t border-border/70 p-3 pt-2.5">
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                disabled={busyId === piece.id || !hasContent}
                                onClick={() => void executeAction("client_approve", piece.id)}
                                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-white transition disabled:opacity-50"
                              >
                                {busyId === piece.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                                Aprovar
                              </button>
                              <button
                                type="button"
                                disabled={busyId === piece.id || !hasContent}
                                onClick={() => { setFeedbackPieceId(piece.id); setFeedbackText(""); setActionError(""); }}
                                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground transition disabled:opacity-50"
                              >
                                <MessageSquareText className="h-4 w-4" />
                                Solicitar ajuste
                              </button>
                            </div>

                            {feedbackPieceId === piece.id ? (
                              <div className="mt-2.5 rounded-xl border border-border bg-card p-3">
                                <div className="mb-2 flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold">O que precisa ser ajustado?</p>
                                  <button type="button" onClick={() => { setFeedbackPieceId(""); setFeedbackText(""); }} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground" aria-label="Cancelar solicitação">
                                    <X className="h-4 w-4" />
                                  </button>
                                </div>
                                <textarea
                                  value={feedbackText}
                                  onChange={(event) => setFeedbackText(event.target.value)}
                                  rows={3}
                                  maxLength={2000}
                                  placeholder="Descreva o ajuste."
                                  className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-next-pink/40"
                                />
                                <button
                                  type="button"
                                  disabled={busyId === piece.id || feedbackText.trim().length < 3}
                                  onClick={() => void executeAction("client_request_changes", piece.id, feedbackText.trim())}
                                  className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                                >
                                  {busyId === piece.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquareText className="h-4 w-4" />}
                                  Enviar ajuste
                                </button>
                              </div>
                            ) : null}

                            {actionError && feedbackPieceId === piece.id ? <p className="mt-2 text-xs text-red-300">{actionError}</p> : null}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {!groups.length ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/[0.4] px-5 py-7 text-center">
              <FolderOpen className="mx-auto h-5 w-5 text-muted-foreground" />
              <p className="mt-2 text-sm font-semibold">Os entregáveis aparecerão aqui.</p>
            </div>
          ) : null}
        </div>
      </section>

      {viewerPiece ? <Viewer piece={viewerPiece} files={viewerFiles} portalToken={portalToken} onClose={() => setViewerPieceId("")} /> : null}
    </>
  );
}
