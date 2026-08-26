import { useEffect, useMemo, useState } from "react";
import { ImageIcon, Loader2, Scissors, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";

const MIN_RATIO = 0.75;
const MAX_RATIO = 5;
const OUTPUT_W = 1200;
const OUTPUT_H = 400;

function imageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Não foi possível ler a imagem selecionada."));
    image.src = url;
  });
}

function canvasToFile(canvas, fileName = "logo-recortado.png") {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error("Não foi possível preparar o recorte do logo."));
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
  if (!ctx) throw new Error("Não foi possível preparar o recorte do logo.");

  const coverScale = Math.max(OUTPUT_W / image.naturalWidth, OUTPUT_H / image.naturalHeight) * zoom;
  const drawW = image.naturalWidth * coverScale;
  const drawH = image.naturalHeight * coverScale;
  const excessX = Math.max(0, drawW - OUTPUT_W);
  const excessY = Math.max(0, drawH - OUTPUT_H);
  const normalizedX = (Number(positionX) + 100) / 200;
  const normalizedY = (Number(positionY) + 100) / 200;
  const dx = -excessX * normalizedX;
  const dy = -excessY * normalizedY;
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

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const ratio = dimensions?.width && dimensions?.height ? dimensions.width / dimensions.height : 0;
  const needsCrop = Boolean(ratio && (ratio < MIN_RATIO || ratio > MAX_RATIO));
  const previewPosition = `${(Number(positionX) + 100) / 2}% ${(Number(positionY) + 100) / 2}%`;
  const helper = useMemo(() => {
    if (!dimensions) return "PNG, JPG ou WEBP. Até 8 MB.";
    if (needsCrop) return "A imagem está fora da proporção recomendada. Ajuste o recorte antes de enviar.";
    return "A proporção está adequada. O arquivo será enviado sem recorte obrigatório.";
  }, [dimensions, needsCrop]);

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
      const uploadFile = needsCrop ? await cropLogo(previewUrl, zoom, positionX, positionY) : file;
      const result = await base44.integrations.Core.UploadFile({ file: uploadFile });
      const url = String(result?.file_url || "").trim();
      if (!url) throw new Error("O upload terminou sem retornar a URL do logo.");
      onChange?.(url);
      toast.success("Logo enviado. Salve os dados da empresa para aplicar.");
      setFile(null);
      setDimensions(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl("");
    } catch (error) {
      toast.error(error?.message || "Não foi possível enviar o logo.");
    } finally {
      setUploading(false);
    }
  };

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

      {value && !previewUrl ? (
        <div className="mt-4 flex items-center gap-4 rounded-xl border border-border bg-background p-3">
          <div className="flex h-20 w-40 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-2">
            <img src={value} alt="Logo atual" className="max-h-full max-w-full object-contain" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-foreground">Logo atual</p>
            <p className="mt-1 truncate text-[11px] text-muted-foreground">{value}</p>
          </div>
          <button type="button" onClick={() => onChange?.("")} disabled={disabled} className="rounded-lg border border-red-500/20 p-2 text-red-400 hover:bg-red-500/10" title="Remover logo">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {previewUrl ? (
        <div className="mt-4 space-y-4">
          <div className="rounded-xl border border-border bg-background p-3">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs">
              <span className={needsCrop ? "font-semibold text-amber-300" : "text-muted-foreground"}>{helper}</span>
              {dimensions ? <span className="shrink-0 text-muted-foreground">{dimensions.width} × {dimensions.height}px</span> : null}
            </div>
            <div className="relative aspect-[3/1] w-full max-w-2xl overflow-hidden rounded-lg border border-dashed border-border bg-white">
              <img
                src={previewUrl}
                alt="Prévia do logo"
                className="absolute inset-0 h-full w-full object-cover"
                style={{ objectPosition: previewPosition, transform: `scale(${zoom})` }}
              />
              {needsCrop ? <div className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-next-purple/40" /> : null}
            </div>
          </div>

          {needsCrop ? (
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-xs text-muted-foreground">Zoom<input type="range" min="1" max="2.5" step="0.05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} className="mt-1 w-full" /></label>
              <label className="text-xs text-muted-foreground">Horizontal<input type="range" min="-100" max="100" step="1" value={positionX} onChange={(event) => setPositionX(Number(event.target.value))} className="mt-1 w-full" /></label>
              <label className="text-xs text-muted-foreground">Vertical<input type="range" min="-100" max="100" step="1" value={positionY} onChange={(event) => setPositionY(Number(event.target.value))} className="mt-1 w-full" /></label>
            </div>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => { setFile(null); setDimensions(null); if (previewUrl) URL.revokeObjectURL(previewUrl); setPreviewUrl(""); }} className="rounded-xl border border-border px-3 py-2 text-xs font-semibold">Cancelar</button>
            <button type="button" onClick={() => void upload()} disabled={uploading} className="inline-flex items-center gap-2 rounded-xl bg-next-purple px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : needsCrop ? <Scissors className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}
              {uploading ? "Enviando..." : needsCrop ? "Recortar e enviar" : "Usar esta imagem"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
