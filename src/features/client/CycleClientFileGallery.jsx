import { useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, Download, ExternalLink, File, FileImage, FolderOpen, Loader2, MessageSquareText, Play, Video, X } from "lucide-react";
import { formatDateBR } from "@/lib/date-format";
import { driveFileViewUrl } from "./drive-file-url";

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

function secureThumbnailUrl(pieceId = "", portalToken = "", portalSession = "") {
  const id = String(pieceId || "").trim();
  const token = String(portalToken || "").trim();
  const session = String(portalSession || "").trim();
  if (!id || !token || !session) return "";
  const params = new URLSearchParams({ token, pieceId: id, mode: "thumbnail", session });
  return `/functions/cycleMedia?${params.toString()}`;
}

function selectedMediaUrl({ cycleId = "", fileId = "", mode = "list", portalToken = "", portalSession = "" } = {}) {
  const params = new URLSearchParams({
    scope: "selected",
    mode,
    cycleId: String(cycleId || ""),
    token: String(portalToken || ""),
    session: String(portalSession || ""),
  });
  if (fileId) params.set("fileId", String(fileId));
  return `/functions/cycleMedia?${params.toString()}`;
}

function formatFileSize(value) {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function selectedFileKind(item = {}) {
  const mime = String(item?.mimeType || "").toLowerCase();
  const name = String(item?.name || "").toLowerCase();
  if (mime.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(name)) return "video";
  if (mime.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic)$/i.test(name)) return "image";
  return "file";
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

function PreviewThumb({ piece, files = [], loading = false, onOpen, portalToken = "", portalSession = "" }) {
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

  const isVideo = fileKind(first) === "video";
  const videoHref = isVideo ? driveFileViewUrl(piece?.finalUrl || first?.url) : "";
  const PreviewElement = videoHref ? "a" : "button";
  const thumbnailUrl = secureThumbnailUrl(piece?.id, portalToken, portalSession) || first.thumbnailUrl || "";

  return (
    <PreviewElement
      {...(videoHref ? { href: videoHref, target: "_blank", rel: "noopener noreferrer", referrerPolicy: "no-referrer" } : { type: "button", onClick: isVideo ? undefined : onOpen, disabled: isVideo })}
      aria-label={(isVideo ? "Abrir " : "Visualizar ") + (piece.title || piece.name || "conteúdo") + (isVideo ? " no Drive" : "")}
      className="group relative h-[74px] w-[100px] shrink-0 overflow-hidden rounded-xl border border-border/70 bg-background/50 sm:h-20 sm:w-28"
    >
      <div className="absolute inset-0 flex items-center justify-center text-muted-foreground/55">
        <FileImage className="h-5 w-5" />
      </div>
      {thumbnailUrl ? <img src={thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" onError={(event) => { if (first.thumbnailUrl && event.currentTarget.src !== first.thumbnailUrl) event.currentTarget.src = first.thumbnailUrl; else event.currentTarget.style.display = "none"; }} /> : null}
      <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
      {isVideo ? (
        <span className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white">
          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
        </span>
      ) : null}
    </PreviewElement>
  );
}

function SelectedMediaViewer({ item, cycleId, portalToken, portalSession, onClose }) {
  if (!item) return null;
  const kind = selectedFileKind(item);
  const viewUrl = selectedMediaUrl({ cycleId, fileId: item.id, mode: "media", portalToken, portalSession });
  const downloadUrl = selectedMediaUrl({ cycleId, fileId: item.id, mode: "download", portalToken, portalSession });

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/95 p-0 backdrop-blur-sm sm:p-5" role="dialog" aria-modal="true">
      <div className="flex h-full w-full flex-col overflow-hidden bg-[#09090b] sm:h-auto sm:max-h-[94vh] sm:max-w-5xl sm:rounded-2xl sm:border sm:border-white/10">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <p className="min-w-0 flex-1 truncate text-sm font-black text-white">{item.name}</p>
          <div className="flex shrink-0 items-center gap-2">
            <a href={downloadUrl} className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/10 bg-white/5 px-3 text-xs font-bold text-white/80">
              <Download className="h-4 w-4" /> Baixar
            </a>
            <button type="button" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/70" aria-label="Fechar visualização">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black p-2 sm:p-4">
          {kind === "video" ? (
            <video src={viewUrl} controls playsInline preload="metadata" className="max-h-[82vh] max-w-full rounded-lg bg-black" />
          ) : kind === "image" ? (
            <img src={viewUrl} alt={item.name || "Take bruto"} className="max-h-[82vh] max-w-full object-contain" />
          ) : (
            <iframe title={item.name || "Arquivo"} src={viewUrl} className="h-[82vh] w-full rounded-lg border-0 bg-white" />
          )}
        </div>
      </div>
    </div>
  );
}

function SelectedMediaModal({ cycleId, portalToken, portalSession, items = [], loading = false, error = "", truncated = false, onClose, onReload }) {
  const [viewerItem, setViewerItem] = useState(null);
  const files = items.filter((item) => !item?.isFolder);
  const groups = useMemo(() => {
    const map = new Map();
    for (const item of files) {
      const label = String(item?.folderPath || "").trim() || "Selecionados";
      if (!map.has(label)) map.set(label, []);
      map.get(label).push(item);
    }
    return [...map.entries()];
  }, [files]);

  return (
    <>
      <div className="fixed inset-0 z-[140] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-label="Takes brutos">
        <div className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-border bg-[#0d0d10] sm:max-w-3xl sm:rounded-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5">
            <div className="min-w-0">
              <p className="text-[9px] font-black uppercase tracking-[0.18em] text-next-pink">Arquivos do ciclo</p>
              <h3 className="mt-0.5 text-lg font-black text-white">Takes brutos</h3>
              <p className="mt-0.5 text-[11px] text-white/45">Somente visualização e download.</p>
            </div>
            <button type="button" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/70" aria-label="Fechar takes brutos">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            {loading ? (
              <div className="flex min-h-44 items-center justify-center gap-2 text-sm text-white/55"><Loader2 className="h-4 w-4 animate-spin" /> Carregando takes...</div>
            ) : error ? (
              <div className="rounded-2xl border border-red-400/20 bg-red-400/[0.05] p-4 text-sm text-red-200">
                <p>{error}</p>
                <button type="button" onClick={onReload} className="mt-3 rounded-xl border border-red-300/20 px-3 py-2 text-xs font-bold">Tentar novamente</button>
              </div>
            ) : !files.length ? (
              <div className="rounded-2xl border border-dashed border-white/10 px-5 py-10 text-center text-white/45">
                <Video className="mx-auto h-6 w-6" />
                <p className="mt-2 text-sm font-semibold">Nenhum take selecionado neste ciclo.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {groups.map(([groupLabel, groupItems]) => (
                  <section key={groupLabel} className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025]">
                    <div className="border-b border-white/10 px-3 py-2.5">
                      <p className="truncate text-xs font-black text-white/80">{groupLabel}</p>
                    </div>
                    <div className="divide-y divide-white/10">
                      {groupItems.map((item) => {
                        const kind = selectedFileKind(item);
                        const Icon = kind === "video" ? Video : kind === "image" ? FileImage : File;
                        const downloadUrl = selectedMediaUrl({ cycleId, fileId: item.id, mode: "download", portalToken, portalSession });
                        return (
                          <div key={item.id} className="flex min-w-0 items-center gap-3 px-3 py-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-next-pink"><Icon className="h-4 w-4" /></span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-white/85">{item.name}</p>
                              {formatFileSize(item.size) ? <p className="mt-0.5 text-[10px] text-white/35">{formatFileSize(item.size)}</p> : null}
                            </div>
                            <div className="flex shrink-0 gap-1.5">
                              <button type="button" onClick={() => setViewerItem(item)} className="inline-flex h-9 items-center whitespace-nowrap rounded-lg border border-next-pink/25 bg-next-pink/10 px-2.5 text-[10px] font-bold text-next-pink">Ver</button>
                              <a href={downloadUrl} aria-label={"Baixar " + item.name} className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-white/60"><Download className="h-3.5 w-3.5" /></a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
                {truncated ? <p className="text-center text-[10px] text-amber-300">Exibindo os primeiros 500 itens deste ciclo.</p> : null}
              </div>
            )}
          </div>
        </div>
      </div>
      {viewerItem ? <SelectedMediaViewer item={viewerItem} cycleId={cycleId} portalToken={portalToken} portalSession={portalSession} onClose={() => setViewerItem(null)} /> : null}
    </>
  );
}

function Viewer({ piece, files = [], portalToken = "", onClose }) {
  const fallback = pieceFallbackFile(piece);
  const items = files.length ? files : fallback ? [fallback] : [];
  const [index, setIndex] = useState(0);
  const selected = items[index] || null;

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
            <div className="relative h-full min-h-[70vh] w-full overflow-hidden bg-black sm:h-[76vh] sm:rounded-xl">
              <iframe
                key={selected.id || selected.url}
                title={selected.name || piece?.name || "Conteúdo"}
                src={drivePreviewUrl(selected.url)}
                className="absolute inset-0 h-full w-full border-0"
                allow="fullscreen"
                allowFullScreen
              />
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

export function CycleClientFileGallery({ files = [], deliverables = [], folderUrl = "", cycleId = "", selectedMediaAvailable = false, loading = false, portalToken = "", portalSession = "", onClientAction }) {
  const [viewerPieceId, setViewerPieceId] = useState("");
  const [feedbackPieceId, setFeedbackPieceId] = useState("");
  const [feedbackText, setFeedbackText] = useState("");
  const [busyId, setBusyId] = useState("");
  const [actionError, setActionError] = useState("");
  const [visible, setVisible] = useState(true);
  const [filesMenuOpen, setFilesMenuOpen] = useState(false);
  const [selectedMediaOpen, setSelectedMediaOpen] = useState(false);
  const [selectedMediaLoading, setSelectedMediaLoading] = useState(false);
  const [selectedMediaError, setSelectedMediaError] = useState("");
  const [selectedMediaItems, setSelectedMediaItems] = useState([]);
  const [selectedMediaTruncated, setSelectedMediaTruncated] = useState(false);

  const collections = useMemo(() => buildFileCollections(files, deliverables), [files, deliverables]);
  const groups = useMemo(() => Object.entries((Array.isArray(deliverables) ? deliverables : []).reduce((acc, piece) => {
    const label = deliverableGroupLabel(piece);
    if (!acc[label]) acc[label] = [];
    acc[label].push(piece);
    return acc;
  }, {})).sort(([left], [right]) => GROUP_ORDER.indexOf(left) - GROUP_ORDER.indexOf(right)), [deliverables]);

  const viewerPiece = deliverables.find((piece) => String(piece.id) === viewerPieceId) || null;
  const viewerFiles = viewerPiece ? (collections.get(String(viewerPiece.id))?.files || []) : [];

  const loadSelectedMedia = async () => {
    if (!cycleId || !portalToken || !portalSession) return;
    setSelectedMediaLoading(true);
    setSelectedMediaError("");
    try {
      const response = await fetch(selectedMediaUrl({ cycleId, mode: "list", portalToken, portalSession }), {
        headers: { accept: "application/json" },
        credentials: "same-origin",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || "Não foi possível carregar os takes brutos.");
      setSelectedMediaItems(Array.isArray(payload?.items) ? payload.items : []);
      setSelectedMediaTruncated(payload?.truncated === true);
    } catch (error) {
      setSelectedMediaError(error?.message || "Não foi possível carregar os takes brutos.");
    } finally {
      setSelectedMediaLoading(false);
    }
  };

  const openSelectedMedia = () => {
    setFilesMenuOpen(false);
    setSelectedMediaOpen(true);
    if (!selectedMediaItems.length && !selectedMediaLoading) void loadSelectedMedia();
  };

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
          <button type="button" onClick={() => setVisible((value) => !value)} aria-expanded={visible} className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left">
            <div className="min-w-0">
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-next-pink">Produção</p>
              <h2 className="mt-1 text-xl font-black">Entregáveis</h2>
            </div>
            <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition ${visible ? "rotate-180" : ""}`} />
          </button>
          {(folderUrl || selectedMediaAvailable) ? (
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setFilesMenuOpen((open) => !open)}
                aria-expanded={filesMenuOpen}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-next-pink px-3 py-2 text-[11px] font-bold text-white"
              >
                Arquivos <ChevronDown className={"h-3 w-3 transition " + (filesMenuOpen ? "rotate-180" : "")} />
              </button>
              {filesMenuOpen ? (
                <div className="absolute right-0 top-full z-30 mt-2 w-48 overflow-hidden rounded-xl border border-border bg-[#111114] p-1.5 shadow-2xl">
                  {folderUrl ? (
                    <a href={folderUrl} target="_blank" rel="noreferrer" onClick={() => setFilesMenuOpen(false)} className="flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-bold text-foreground hover:bg-white/[0.05]">
                      <FolderOpen className="h-3.5 w-3.5 text-next-pink" /> Abrir entregáveis <ExternalLink className="ml-auto h-3 w-3 text-muted-foreground" />
                    </a>
                  ) : null}
                  {selectedMediaAvailable ? (
                    <button type="button" onClick={openSelectedMedia} className="flex min-h-10 w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-left text-[11px] font-bold text-foreground hover:bg-white/[0.05]">
                      <Video className="h-3.5 w-3.5 text-next-pink" /> Abrir takes brutos
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {visible ? <div className="space-y-4">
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
                          <PreviewThumb piece={piece} files={pieceFiles} loading={loading} portalToken={portalToken} portalSession={portalSession} onOpen={() => hasContent && setViewerPieceId(String(piece.id))} />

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
        </div> : null}
      </section>

      {viewerPiece ? <Viewer piece={viewerPiece} files={viewerFiles} portalToken={portalToken} onClose={() => setViewerPieceId("")} /> : null}
      {selectedMediaOpen ? (
        <SelectedMediaModal
          cycleId={cycleId}
          portalToken={portalToken}
          portalSession={portalSession}
          items={selectedMediaItems}
          loading={selectedMediaLoading}
          error={selectedMediaError}
          truncated={selectedMediaTruncated}
          onReload={() => void loadSelectedMedia()}
          onClose={() => setSelectedMediaOpen(false)}
        />
      ) : null}
    </>
  );
}
