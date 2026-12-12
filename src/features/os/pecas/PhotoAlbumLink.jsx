import { useEffect, useRef, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { driveService } from "@/services/drive/drive.service";
import { getCurrentAccessProfile } from "@/security/access-session";

export function photoAlbumHref(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" && url.hostname === "drive.google.com"
      && /^\/drive\/(?:u\/\d+\/)?folders\/[^/]+\/?$/.test(url.pathname) ? url.toString() : "";
  } catch { return ""; }
}

export function PhotoAlbumLink({ pieceId, linkedUrl = "", empresaId = "", canDiscover = false, enabled = true, className = "", onLinked = undefined }) {
  const known = photoAlbumHref(linkedUrl);
  const key = JSON.stringify([empresaId, pieceId]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: "", href: "", state: "", imageCount: null });
  const callback = useRef(onLinked);
  callback.current = onLinked;
  const active = result.key === key ? result : { href: "", state: "", imageCount: null };
  const href = known || active.href;

  useEffect(() => {
    if (!enabled || !canDiscover || !pieceId) return;
    let cancelled = false;
    setResult((previous) => previous.key === key ? { ...previous, state: "checking" } : { key, href: "", state: "checking", imageCount: null });
    const stillCurrent = () => !cancelled && (!empresaId || getCurrentAccessProfile()?.empresa_id === empresaId);
    void driveService.discoverPhotoAlbum({ pecaId: pieceId, empresaId }).then((response) => {
      if (!stillCurrent()) return;
      const url = response?.found ? photoAlbumHref(response.webViewLink) : "";
      setResult({ key, href: url, state: url ? "found" : response?.state || "empty", imageCount: Number.isInteger(response?.imageCount) ? response.imageCount : null });
      if (url && response?.linked) callback.current?.(url, response);
    }).catch(() => {
      if (stillCurrent()) setResult((previous) => previous.key === key ? { ...previous, state: "error" } : { key, href: "", state: "error", imageCount: null });
    });
    return () => { cancelled = true; };
  }, [attempt, canDiscover, enabled, empresaId, key, known, pieceId]);

  useEffect(() => {
    if (!enabled || !canDiscover || !pieceId) return;
    const refresh = () => setAttempt((value) => value + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [canDiscover, enabled, pieceId]);

  if (href) return <span className="inline-flex flex-wrap items-center gap-2">
    <a href={href} target="_blank" rel="noreferrer" className={className}><ExternalLink className="h-3.5 w-3.5" /> Abrir álbum</a>
    {canDiscover ? <button type="button" title="Atualizar contagem de fotos" aria-label="Atualizar contagem de fotos" disabled={active.state === "checking"} onClick={() => setAttempt((value) => value + 1)} className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" /></button> : null}
    {active.imageCount !== null ? <span className="text-[10px] text-muted-foreground">{active.imageCount} {active.imageCount === 1 ? "imagem no álbum" : "imagens no álbum"}</span> : null}
  </span>;
  if (!canDiscover || !pieceId) return null;
  const checking = active.state === "checking";
  const explanation = active.state === "ambiguous" ? "Mais de um álbum possível. Confira a pasta de entregáveis."
    : active.state === "structure_required" ? "Sincronize as pastas do Drive."
    : active.state === "error" ? "Não foi possível consultar o Drive."
    : active.state === "empty" ? "Nenhuma foto encontrada na pasta final." : "";
  return <span className="inline-flex flex-col items-start gap-1">
    <button type="button" disabled={checking} onClick={() => setAttempt((value) => value + 1)} className={className}>
      <RefreshCw className="h-3.5 w-3.5" /> {checking ? "Localizando álbum..." : "Verificar álbum"}
    </button>
    {explanation ? <span className="text-[10px] text-muted-foreground" role="status">{explanation}</span> : null}
  </span>;
}
