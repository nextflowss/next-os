import { useMemo, useState } from "react";
import { ExternalLink, FileImage, FolderOpen, Images, Layers3, Play, Video, X } from "lucide-react";

const STATUS_CLASS = {
  aprovado: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  publicado: "border-next-cyan/20 bg-next-cyan/10 text-next-cyan",
  aguardando_aprovacao: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  producao: "border-next-pink/20 bg-next-pink/10 text-next-pink",
};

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

function formatFileSize(value) {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
  return (bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " MB";
}

function drivePreviewUrl(value = "") {
  const url = String(value || "");
  const match = url.match(/\/file\/d\/([^/?#]+)/i);
  return match?.[1] ? "https://drive.google.com/file/d/" + match[1] + "/preview" : url;
}

function buildFileCollections(files = [], deliverables = []) {
  const pieces = Array.isArray(deliverables) ? deliverables : [];
  const pieceById = new Map(pieces.map((piece, index) => [String(piece.id || ""), { piece, index }]));
  const normalizedPieces = pieces.map((piece, index) => ({ piece, index, normalized: normalizeContentName(piece.name) }));
  const collections = new Map();

  const matchPiece = (file) => {
    const direct = pieceById.get(String(file?.pieceId || ""));
    if (direct) return direct;
    const candidates = [file?.category, fileBaseName(file?.name)].map(normalizeContentName).filter(Boolean);
    return normalizedPieces.find(({ normalized }) => normalized && candidates.some((candidate) => candidate === normalized || candidate.startsWith(normalized) || normalized.startsWith(candidate))) || null;
  };

  for (const file of Array.isArray(files) ? files : []) {
    const matched = matchPiece(file);
    const kind = fileKind(file);
    const category = String(file?.category || "").trim();
    let key = "";
    let label = "";
    let type = "";
    let index = 9999;
    let piece = null;

    if (matched?.piece) {
      piece = matched.piece;
      index = matched.index;
      key = "piece:" + piece.id;
      label = piece.name || category || fileBaseName(file.name);
      type = piece.type || kind;
    } else if (category) {
      key = "folder:" + (normalizeContentName(category) || category);
      label = category;
      type = /carrossel/i.test(category) ? "carrossel" : kind === "image" ? "images" : kind;
    } else if (kind === "video") {
      key = "file:" + file.id;
      label = fileBaseName(file.name);
      type = "video";
    } else if (kind === "image") {
      key = "loose-images";
      label = "Imagens";
      type = "images";
    } else {
      key = "other-files";
      label = "Outros arquivos";
      type = "file";
    }

    if (!collections.has(key)) {
      collections.set(key, {
        key,
        label,
        type,
        piece,
        index,
        files: [],
        folderUrl: file?.parentFolderUrl || (piece?.type === "carrossel" ? piece?.finalUrl : ""),
      });
    }
    const collection = collections.get(key);
    collection.files.push(file);
    if (!collection.folderUrl && file?.parentFolderUrl) collection.folderUrl = file.parentFolderUrl;
  }

  return [...collections.values()].sort((left, right) => left.index - right.index || left.label.localeCompare(right.label, "pt-BR", { numeric: true }));
}

function mediaLabel(collection) {
  const count = collection.files.length;
  const type = String(collection.type || "");
  if (type === "carrossel") return "Carrossel · " + count + " " + (count === 1 ? "página" : "páginas");
  if (type === "images") return count + " " + (count === 1 ? "imagem" : "imagens");
  if (collection.files.some((file) => fileKind(file) === "video")) return "Vídeo";
  return count + " " + (count === 1 ? "arquivo" : "arquivos");
}

function CollectionIcon({ collection }) {
  if (collection.type === "carrossel") return <Layers3 className="h-4 w-4" />;
  if (collection.type === "images") return <Images className="h-4 w-4" />;
  if (collection.files.some((file) => fileKind(file) === "video")) return <Video className="h-4 w-4" />;
  return <FileImage className="h-4 w-4" />;
}

function Thumb({ file, index, onOpen, large = false }) {
  const kind = fileKind(file);
  return (
    <button
      type="button"
      onClick={() => onOpen(file)}
      className={"group relative overflow-hidden rounded-xl border border-border/70 bg-background/60 text-left " + (large ? "aspect-video w-full" : "aspect-[4/5] min-h-24")}
      title={"Abrir " + (file.name || "arquivo")}
    >
      <div className="absolute inset-0 flex items-center justify-center text-muted-foreground/60">
        {kind === "video" ? <Video className={large ? "h-10 w-10" : "h-6 w-6"} /> : <FileImage className={large ? "h-10 w-10" : "h-6 w-6"} />}
      </div>
      {file.thumbnailUrl ? (
        <img
          src={file.thumbnailUrl}
          alt=""
          loading="lazy"
          onError={(event) => { event.currentTarget.style.display = "none"; }}
          className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-[1.025]"
        />
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent" />
      {kind === "video" ? (
        <span className="absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/55 text-white backdrop-blur">
          <Play className="ml-0.5 h-4 w-4 fill-current" />
        </span>
      ) : (
        <span className="absolute bottom-2 left-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-black/65 px-1.5 text-[10px] font-black text-white">{index + 1}</span>
      )}
    </button>
  );
}

export function CycleClientFileGallery({ files = [], deliverables = [], folderUrl = "", loading = false }) {
  const [previewFile, setPreviewFile] = useState(null);
  const collections = useMemo(() => buildFileCollections(files, deliverables), [files, deliverables]);

  return (
    <>
      <section className="cycle-client-filebar mb-6 overflow-hidden rounded-3xl border border-border/70 bg-card/[0.68] backdrop-blur">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-next-pink/20 bg-next-pink/10 text-next-pink">
              <FolderOpen className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="font-black text-foreground">Conteúdos finais</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Vídeos, carrosséis e imagens organizados por entrega.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {collections.length > 0 ? <span className="rounded-full border border-border bg-background/50 px-3 py-1.5 text-[10px] font-bold text-muted-foreground">{collections.length} {collections.length === 1 ? "conteúdo" : "conteúdos"}</span> : null}
            {folderUrl ? (
              <a href={folderUrl} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-2.5 text-sm font-bold text-white transition hover:-translate-y-0.5 hover:bg-next-pink/90">
                Abrir pasta <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
        </div>

        <div className="border-t border-border/70 p-4 sm:p-5">
          {loading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="overflow-hidden rounded-2xl border border-border/70 bg-background/[0.3] p-3">
                  <div className="aspect-video animate-pulse rounded-xl bg-foreground/[0.06]" />
                  <div className="mt-3 h-3 w-24 animate-pulse rounded bg-foreground/[0.06]" />
                  <div className="mt-2 h-4 w-40 animate-pulse rounded bg-foreground/[0.06]" />
                </div>
              ))}
            </div>
          ) : collections.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {collections.map((collection) => {
                const first = collection.files[0];
                const videoCollection = collection.files.length === 1 && fileKind(first) === "video";
                const visualFiles = collection.files.filter((file) => ["image", "video"].includes(fileKind(file)));
                const actionUrl = collection.folderUrl || collection.piece?.finalUrl || first?.url || "";
                const totalSize = collection.files.reduce((sum, file) => sum + Number(file.size || 0), 0);
                const statusKey = collection.piece?.statusKey || "";
                return (
                  <article key={collection.key} className="overflow-hidden rounded-2xl border border-border/80 bg-background/[0.38]">
                    <div className="p-3">
                      {videoCollection ? (
                        <Thumb file={first} index={0} onOpen={setPreviewFile} large />
                      ) : visualFiles.length ? (
                        <div className={"grid gap-2 " + (visualFiles.length === 1 ? "grid-cols-1" : visualFiles.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
                          {visualFiles.slice(0, 6).map((file, index) => <Thumb key={file.id} file={file} index={index} onOpen={setPreviewFile} />)}
                        </div>
                      ) : (
                        <div className="flex aspect-video items-center justify-center rounded-xl border border-border/70 bg-background/50 text-muted-foreground">
                          <CollectionIcon collection={collection} />
                        </div>
                      )}
                    </div>

                    <div className="border-t border-border/70 px-4 pb-4 pt-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-next-cyan">
                            <CollectionIcon collection={collection} />
                            <span className="text-[10px] font-black uppercase tracking-[0.14em]">{mediaLabel(collection)}</span>
                          </div>
                          <h3 className="mt-1.5 truncate text-base font-black text-foreground">{collection.label}</h3>
                          {collection.piece?.title ? <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{collection.piece.title}</p> : null}
                        </div>
                        {statusKey ? <span className={"shrink-0 rounded-full border px-2 py-1 text-[9px] font-semibold " + (STATUS_CLASS[statusKey] || "border-border text-muted-foreground")}>{collection.piece?.status}</span> : null}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                        {collection.files.length > 1 ? <span>{collection.files.length} arquivos</span> : null}
                        {totalSize > 0 ? <span>{formatFileSize(totalSize)}</span> : null}
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {first ? (
                          <button type="button" onClick={() => setPreviewFile(first)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-next-cyan/20 bg-next-cyan/10 px-3 py-2 text-xs font-bold text-next-cyan transition hover:bg-next-cyan/15">
                            {videoCollection ? <><Play className="h-3.5 w-3.5 fill-current" /> Assistir</> : <><EyeIcon /> Visualizar</>}
                          </button>
                        ) : <span />}
                        {actionUrl ? (
                          <a href={actionUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs font-bold text-foreground/80 transition hover:border-next-pink/30 hover:text-next-pink">
                            {collection.type === "carrossel" ? "Abrir carrossel" : "Abrir no Drive"} <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-border bg-background/25 px-4 py-6 text-center">
              <FolderOpen className="mx-auto h-5 w-5 text-muted-foreground" />
              <p className="mt-2 text-sm font-semibold text-foreground/80">Os conteúdos finais aparecerão aqui.</p>
              <p className="mt-1 text-xs text-muted-foreground">Quando um arquivo for enviado para um entregável, ele será organizado automaticamente.</p>
            </div>
          )}
        </div>
      </section>

      {previewFile ? (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0d] shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{fileBaseName(previewFile.name) || "Visualização"}</p>
                <p className="mt-0.5 text-[10px] text-white/50">{fileKind(previewFile) === "video" ? "Vídeo" : fileKind(previewFile) === "image" ? "Imagem" : "Arquivo"}</p>
              </div>
              <button type="button" onClick={() => setPreviewFile(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white" aria-label="Fechar visualização"><X className="h-4 w-4" /></button>
            </div>
            <div className="min-h-0 flex-1 bg-black">
              <iframe title={previewFile.name || "Arquivo"} src={drivePreviewUrl(previewFile.url)} className="h-[72vh] w-full border-0" allow="autoplay; fullscreen" />
            </div>
            <div className="flex justify-end border-t border-white/10 px-4 py-3">
              <a href={previewFile.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-next-pink px-4 py-2 text-xs font-bold text-white">Abrir no Drive <ExternalLink className="h-3.5 w-3.5" /></a>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function EyeIcon() {
  return <FileImage className="h-3.5 w-3.5" />;
}
