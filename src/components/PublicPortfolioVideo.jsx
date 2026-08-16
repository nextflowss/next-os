import { useEffect, useRef, useState } from "react";
import { Play, RefreshCw } from "lucide-react";
import { base44 } from "@/api/base44Client";

export default function PublicPortfolioVideo({ media, poster, className = "", autoPlay = false }) {
  const [blobUrl, setBlobUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const videoRef = useRef(null);

  useEffect(() => () => {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }, [blobUrl]);

  useEffect(() => {
    setError("");
    setLoading(false);
    setBlobUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return "";
    });
  }, [media?.id]);

  const loadVideo = async () => {
    if (!media?.id || loading) return;
    setLoading(true);
    setError("");
    try {
      const response = await base44.functions.fetch("publicPortfolio", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operation: "media", media_id: media.id }),
      });
      if (!response.ok) throw new Error("Vídeo indisponível");
      const blob = await response.blob();
      if (!blob.size) throw new Error("Vídeo vazio");
      const nextUrl = URL.createObjectURL(blob);
      setBlobUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return nextUrl;
      });
      requestAnimationFrame(() => {
        const element = videoRef.current;
        if (!element) return;
        element.load();
        element.play().catch(() => {});
      });
    } catch {
      setError("Não foi possível carregar o vídeo agora.");
    } finally {
      setLoading(false);
    }
  };

  if (blobUrl) {
    return (
      <video
        ref={videoRef}
        src={blobUrl}
        poster={poster || undefined}
        controls
        playsInline
        autoPlay={autoPlay}
        preload="auto"
        className={className}
      />
    );
  }

  return (
    <div className={`relative overflow-hidden bg-black ${className}`}>
      {poster ? <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover" /> : null}
      <div className="absolute inset-0 bg-black/15" />
      <button
        type="button"
        onClick={loadVideo}
        disabled={loading}
        aria-label={loading ? "Carregando vídeo" : "Reproduzir vídeo"}
        className="absolute inset-0 flex items-center justify-center disabled:cursor-wait"
      >
        <span className="flex h-16 w-16 items-center justify-center rounded-full border border-white/40 bg-black/35 text-white shadow-xl backdrop-blur-sm transition-transform hover:scale-105">
          {loading ? <RefreshCw className="h-6 w-6 animate-spin" /> : <Play className="ml-1 h-7 w-7 fill-white" />}
        </span>
      </button>
      {error ? (
        <div className="absolute inset-x-3 bottom-3 rounded-lg bg-black/75 px-3 py-2 text-center text-xs text-white/80 backdrop-blur-sm">
          {error}
          <button type="button" onClick={loadVideo} className="ml-2 font-semibold text-next-cyan hover:underline">Tentar novamente</button>
        </div>
      ) : null}
    </div>
  );
}
