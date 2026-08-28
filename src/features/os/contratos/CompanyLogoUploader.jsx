import { useEffect, useRef, useState } from "react";
import { ImageIcon, Loader2, Move, RotateCcw, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";

const OUTPUT_W = 1200;
const OUTPUT_H = 400;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function imageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Não foi possível ler a imagem selecionada."));
    image.src = url;
  });
}

function canvasToFile(canvas, fileName = "logo-ajustado.png") {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error("Não foi possível preparar o logo."));
      resolve(new File([blob], fileName, { type: "image/png" }));
    }, "image/png", 0.96);
  });
}

async function cropLogo(previewUrl, zoom, positionX, positionY) {
  const image = await imageFromUrl(previewUrl);
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_W;
  canvas.height = OUTPUT_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível preparar o logo.");

  // Começa mostrando a imagem inteira dentro da área. O usuário pode aproximar e reposicionar.
  const containScale = Math.min(OUTPUT_W / image.naturalWidth, OUTPUT_H / image.naturalHeight);
  const drawW = image.naturalWidth * containScale * zoom;
  const drawH = image.naturalHeight * containScale * zoom;
  const normalizedX = (Number(positionX) + 100) / 200;
  const normalizedY = (Number(positionY) + 100) / 200;
  const dx = drawW <= OUTPUT_W
    ? (OUTPUT_W - drawW) * normalizedX
    : -(drawW - OUTPUT_W) * normalizedX;
  const dy = drawH <= OUTPUT_H
    ? (OUTPUT_H - drawH) * normalizedY
    : -(drawH - OUTPUT_H) * normalizedY;

  ctx.clearRect(0, 0, OUTPUT_W, OUTPUT_H);
  ctx.drawImage(image, dx, dy, drawW, drawH);
  return canvasToFile(canvas);
}

export function CompanyLogoUploader({ value = "", onChange, disabled = false }) {
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [dimensions, setDimensions] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [positionX, setPositionX] = useState(0);
  const [positionY, setPositionY] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const closeEditor = () => {
    setFile(null);
    setDimensions(null);
    setZoom(1);
    setPositionX(0);
    setPositionY(0);
    setDragging(false);
    dragStart.current = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
  };

  const chooseFile = (event) => {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (!selected) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(selected.type)) {
      toast.error("Use um arquivo PNG, JPG ou WEBP.");
      return;
    }
    if (selected.size > 8 * 1024 * 1024) {
      toast.error("O logo deve ter no máximo 8 MB.");
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const nextUrl = URL.createObjectURL(selected);
    setFile(selected);
    setPreviewUrl(nextUrl);
    setDimensions(null);
    setZoom(1);
    setPositionX(0);
    setPositionY(0);
    imageFromUrl(nextUrl)
      .then((image) => setDimensions({ width: image.naturalWidth, height: image.naturalHeight }))
      .catch((error) => toast.error(error.message));
  };

  const upload = async () => {
    if (!file || !previewUrl) return;
    setUploading(true);
    try {
      const uploadFile = await cropLogo(previewUrl, zoom, positionX, positionY);
      const result = await base44.integrations.Core.UploadFile({ file: uploadFile });
      const url = String(result?.file_url || "").trim();
      if (!url) throw new Error("O upload terminou sem retornar a URL do logo.");
      onChange?.(url);
      toast.success("Logo ajustado e enviado. Salve os dados da empresa para aplicar.");
      closeEditor();
    } catch (error) {
      toast.error(error?.message || "Não foi possível enviar o logo.");
    } finally {
      setUploading(false);
    }
  };

  const beginDrag = (event) => {
    if (uploading) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragStart.current = {
      x: event.clientX,
      y: event.clientY,
      positionX,
      positionY,
      width: event.currentTarget.clientWidth || 1,
      height: event.currentTarget.clientHeight || 1,
    };
    setDragging(true);
  };

  const moveDrag = (event) => {
    if (!dragging || !dragStart.current) return;
    const start = dragStart.current;
    const dx = ((event.clientX - start.x) / start.width) * 200;
    const dy = ((event.clientY - start.y) / start.height) * 200;
    setPositionX(clamp(start.positionX + dx, -100, 100));
    setPositionY(clamp(start.positionY + dy, -100, 100));
  };

  const endDrag = () => {
    setDragging(false);
    dragStart.current = null;
  };

  const previewPosition = `${(Number(positionX) + 100) / 2}% ${(Number(positionY) + 100) / 2}%`;

  return (
    <div className="md:col-span-2 rounded-2xl border border-border bg-secondary/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground">Logotipo da empresa</p>
          <p className="mt-1 text-xs text-muted-foreground">Usado nos PDFs, contratos e no portal do cliente.</p>
        </div>
        <label className={`inline-flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:border-next-purple/40"}`}>
          <Upload className="h-4 w-4" /> Escolher imagem
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseFile} disabled={disabled} className="hidden" />
        </label>
      </div>

      {value ? (
        <div className="mt-4 flex items-center gap-4 rounded-xl border border-border bg-background p-3">
          <div className="flex h-20 w-40 items-center justify-center overflow-hidden rounded-lg border border-border bg-black/40 p-2">
            <img src={value} alt="Logo atual" className="max-h-full max-w-full object-contain" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-foreground">Logo atual</p>
            <p className="mt-1 text-[11px] text-muted-foreground">A imagem já está salva no formato usado pelos documentos e portal.</p>
          </div>
          <button type="button" onClick={() => onChange?.("")} disabled={disabled} className="rounded-lg border border-red-500/20 p-2 text-red-400 hover:bg-red-500/10" title="Remover logo">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {previewUrl ? (
        <div className="os-modal-overlay fixed inset-0 z-[90] overflow-y-auto bg-black/85 p-4 backdrop-blur-sm" onClick={() => !uploading && closeEditor()}>
          <div className="mx-auto my-6 w-full max-w-5xl rounded-2xl border border-border bg-card p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-foreground">Ajustar logotipo</h3>
                <p className="mt-1 text-xs text-muted-foreground">Arraste a imagem para posicionar e use o zoom para ajustar dentro da área final.</p>
              </div>
              <button type="button" onClick={closeEditor} disabled={uploading} className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
            </div>

            <div className="mt-5 rounded-xl border border-border bg-background p-3">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><Move className="h-3.5 w-3.5" /> Arraste diretamente sobre a imagem</span>
                {dimensions ? <span>{dimensions.width} × {dimensions.height}px</span> : null}
              </div>
              <div
                role="presentation"
                onPointerDown={beginDrag}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                className={`relative aspect-[3/1] w-full overflow-hidden rounded-xl border-2 border-dashed border-next-purple/50 bg-black/70 select-none touch-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
              >
                <img
                  src={previewUrl}
                  alt="Prévia do logo"
                  draggable={false}
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain transition-transform duration-75"
                  style={{ objectPosition: previewPosition, transform: `scale(${zoom})`, transformOrigin: previewPosition }}
                />
                <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/10" />
              </div>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
              <label className="text-xs font-semibold text-muted-foreground">
                Zoom · {Math.round(zoom * 100)}%
                <input type="range" min={MIN_ZOOM} max={MAX_ZOOM} step="0.05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} className="mt-2 w-full accent-purple-500" />
              </label>
              <button type="button" onClick={() => { setZoom(1); setPositionX(0); setPositionY(0); }} className="inline-flex items-center justify-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
                <RotateCcw className="h-4 w-4" /> Centralizar
              </button>
            </div>

            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={closeEditor} disabled={uploading} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted-foreground">Cancelar</button>
              <button type="button" onClick={() => void upload()} disabled={uploading} className="inline-flex items-center gap-2 rounded-xl bg-next-purple px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
                {uploading ? "Enviando..." : "Usar imagem ajustada"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
