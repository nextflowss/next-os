import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Play, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { getGoogleDrivePreviewUrl, isGoogleDrivePreviewUrl } from "@/lib/google-drive-media";
import { getInstagramEmbedUrl } from "@/lib/instagram-media";

// ─── Thumbnail card ───────────────────────────────────────────────────────────
function WorkThumb({ work, isActive, onClick }) {
  return (
    <motion.div
      layout
      onClick={onClick}
      className={`force-dark-surface relative group cursor-pointer rounded-2xl overflow-hidden aspect-video select-none transition-all duration-300 ${
        isActive ? "ring-2 ring-next-pink ring-offset-2 ring-offset-black" : "hover:scale-[1.02]"
      }`}
      whileHover={{ y: -2 }}
    >
      {/* Thumbnail image */}
      <img
        src={work.capa}
        alt={work.nome_do_trabalho}
        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        loading="lazy"
      />

      {/* Overlay */}
      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-transparent opacity-70 group-hover:opacity-50 transition-opacity duration-300" />

      {/* Play icon */}
      <div className={`absolute inset-0 flex items-center justify-center transition-all duration-300 ${
        isActive ? "opacity-0" : "opacity-0 group-hover:opacity-100"
      }`}>
        <div className="w-14 h-14 rounded-full bg-white/15 backdrop-blur-sm border border-white/30 flex items-center justify-center">
          <Play className="w-5 h-5 text-white fill-white ml-0.5" />
        </div>
      </div>

      {/* Info */}
      <div className="absolute bottom-0 left-0 right-0 p-4">
        <p className="text-white/50 text-[10px] uppercase tracking-widest mb-1">{work.categoria}</p>
        <h3 className="text-white font-black text-sm leading-tight">{work.nome_do_trabalho}</h3>

      </div>

      {/* Active indicator arrow */}
      {isActive && (
        <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-full w-0 h-0 z-10"
          style={{
            borderLeft: "12px solid transparent",
            borderRight: "12px solid transparent",
            borderTop: "10px solid hsl(var(--next-pink))",
          }}
        />
      )}
    </motion.div>
  );
}

// ─── Expanded panel ───────────────────────────────────────────────────────────
function ExpandedPanel({ work, onClose }) {
  const caseMedia = Array.isArray(work.media) ? work.media : [];
  const featuredMedia = caseMedia[0] || null;
  const videoSrc = work.videoId
    ? `https://www.youtube.com/embed/${work.videoId}?autoplay=1&rel=0&modestbranding=1`
    : null;

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="col-span-full overflow-hidden"
      style={{ gridColumn: "1 / -1" }}
    >
      <div className="force-dark-surface relative bg-[#0a0a0a] border border-white/[0.08] rounded-2xl overflow-hidden mx-0 my-2">
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 z-20 w-9 h-9 rounded-xl bg-black/60 backdrop-blur-md border border-white/10 flex items-center justify-center text-white/50 hover:text-white hover:border-white/30 transition-all"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Content split layout */}
        <div className="flex flex-col md:flex-row">
          {/* Left: case media gallery. Cases always present portfolio media in 9:16. */}
          <div className="md:w-[65%] bg-black p-3 md:p-4">
            {caseMedia.length > 0 ? (
              <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2" style={{ scrollbarWidth: "thin" }}>
                {caseMedia.map((media) => (
                  <div key={media.id} className="relative aspect-[9/16] w-[78%] min-w-[78%] sm:w-[48%] sm:min-w-[48%] lg:w-[42%] lg:min-w-[42%] max-h-[720px] snap-start overflow-hidden rounded-xl border border-white/[0.08] bg-black">
                    {media.tipo_midia === "video" && media.media_url && isGoogleDrivePreviewUrl(media.media_url) ? (
                      <iframe
                        src={getGoogleDrivePreviewUrl(media.media_url)}
                        title={`Vídeo: ${work.nome_do_trabalho}`}
                        allow="autoplay; fullscreen"
                        allowFullScreen
                        className="absolute inset-0 h-full w-full border-0"
                      />
                    ) : media.origem === "instagram" && getInstagramEmbedUrl(media.permalink) ? (
                      <iframe
                        src={getInstagramEmbedUrl(media.permalink)}
                        title={`Instagram: ${work.nome_do_trabalho}`}
                        allow="autoplay; encrypted-media; fullscreen"
                        allowFullScreen
                        loading="lazy"
                        className="absolute inset-0 h-full w-full border-0 bg-black"
                      />
                    ) : media.tipo_midia === "video" && media.media_url ? (
                      <video
                        src={media.media_url}
                        poster={media.thumbnail_url || work.capa}
                        controls
                        playsInline
                        preload="metadata"
                        className="absolute inset-0 h-full w-full object-contain"
                      />
                    ) : (
                      <img
                        src={media.thumbnail_url || (isGoogleDrivePreviewUrl(media.media_url) ? work.capa : media.media_url) || work.capa}
                        alt={work.nome_do_trabalho}
                        className="absolute inset-0 h-full w-full object-cover"
                        loading="lazy"
                        onError={(event) => {
                          if (work.capa && event.currentTarget.src !== work.capa) event.currentTarget.src = work.capa;
                        }}
                      />
                    )}
                  </div>
                ))}
              </div>
            ) : videoSrc ? (
              <div className="relative mx-auto aspect-[9/16] max-h-[720px] max-w-[405px] overflow-hidden rounded-xl bg-black">
                <iframe
                  src={videoSrc}
                  title={work.nome_do_trabalho}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="absolute inset-0 h-full w-full"
                  style={{ border: "none" }}
                />
              </div>
            ) : (
              <div className="relative mx-auto aspect-[9/16] max-h-[720px] max-w-[405px] overflow-hidden rounded-xl bg-black">
                <img src={work.capa} alt={work.nome_do_trabalho} className="absolute inset-0 h-full w-full object-cover" />
              </div>
            )}
          </div>

          {/* Right: Info (35%) */}
          <div className="md:w-[35%] p-7 flex flex-col justify-between gap-5">
            {/* Header */}
            <div>
              {/* Logo placeholder or category badge */}
              <div className="inline-flex items-center gap-2 bg-white/[0.04] border border-white/[0.08] rounded-full px-3 py-1.5 mb-4">
                <div className="w-4 h-4 rounded-full bg-next-pink/60" />
                <span className="text-white/50 text-[10px] font-bold uppercase tracking-wider">{work.cliente}</span>
              </div>

              {/* Title */}
              <h2 className="text-2xl font-black text-white leading-tight mb-3">
                {work.nome_do_trabalho}
              </h2>

              {/* Category */}
              <p className="text-next-pink text-[10px] font-bold uppercase tracking-[0.2em] mb-4">
                {work.categoria}
              </p>

              {/* Description */}
              <p className="text-white/50 text-sm leading-relaxed">{work.solucao || work.resumo}</p>
            </div>

            {/* Metrics */}
            {work.metricas?.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {work.metricas.slice(0, 3).map(m => (
                  <div key={m.label} className="bg-white/[0.03] border border-white/[0.07] rounded-xl p-3 text-center">
                    <div className="text-next-pink font-black text-lg leading-none">{m.valor}</div>
                    <div className="text-white/30 text-[9px] uppercase tracking-wide mt-1 leading-tight">{m.label}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Services */}
            <div className="flex flex-wrap gap-1.5">
              {work.servicos_prestados?.map(s => (
                <span key={s} className="text-[10px] text-white/35 border border-white/[0.08] px-2.5 py-1 rounded-full">
                  {s}
                </span>
              ))}
            </div>

            {/* CTA */}
            <div className="flex flex-wrap gap-2">
              <Link
                to="/quiz"
                className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-5 py-3 rounded-xl text-sm transition-all hover:scale-[1.02] w-fit"
              >
                Quero resultado assim <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              {featuredMedia?.permalink && <a href={featuredMedia.permalink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 border border-white/10 bg-white/[0.04] px-5 py-3 rounded-xl text-sm font-semibold text-white/70 hover:text-white hover:border-white/20 transition-colors">Ver no Instagram <ArrowRight className="w-3.5 h-3.5" /></a>}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// ─── Main grid ────────────────────────────────────────────────────────────────
export default function WorksExpandableGrid({ works }) {
  const [activeId, setActiveId] = useState(null);
  const [cols, setCols] = useState(3);
  const gridRef = useRef(null);
  const panelRef = useRef(null);

  // Detect column count from CSS grid
  const detectCols = useCallback(() => {
    if (!gridRef.current) return;
    const style = window.getComputedStyle(gridRef.current);
    const templateCols = style.getPropertyValue("grid-template-columns");
    const count = templateCols.split(" ").length;
    setCols(count);
  }, []);

  useEffect(() => {
    detectCols();
    window.addEventListener("resize", detectCols);
    return () => window.removeEventListener("resize", detectCols);
  }, [detectCols]);

  // Scroll panel into view after open
  useEffect(() => {
    if (activeId && panelRef.current) {
      setTimeout(() => {
        panelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 100);
    }
  }, [activeId]);

  const activeIndex = works.findIndex(w => w.id === activeId);

  // Calculate after which index to inject the panel (end of active row)
  const getInsertAfterIndex = () => {
    if (activeIndex === -1) return -1;
    const row = Math.floor(activeIndex / cols);
    const lastInRow = Math.min((row + 1) * cols - 1, works.length - 1);
    return lastInRow;
  };

  const insertAfter = getInsertAfterIndex();

  const handleThumbClick = (id) => {
    setActiveId(prev => (prev === id ? null : id));
  };

  // Build items list with panel injected after the right row
  const renderItems = [];
  for (let i = 0; i < works.length; i++) {
    const work = works[i];
    renderItems.push(
      <WorkThumb
        key={work.id}
        work={work}
        isActive={activeId === work.id}
        onClick={() => handleThumbClick(work.id)}
      />
    );
    // Inject panel after last item in the active row
    if (i === insertAfter && activeId !== null) {
      renderItems.push(
        <div key="panel-anchor" ref={panelRef} className="col-span-full" style={{ gridColumn: "1 / -1" }}>
          <AnimatePresence>
            {activeId && (
              <ExpandedPanel
                key={activeId}
                work={works.find(w => w.id === activeId)}
                onClose={() => setActiveId(null)}
              />
            )}
          </AnimatePresence>
        </div>
      );
    }
  }

  return (
    <div
      ref={gridRef}
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
    >
      {renderItems}
    </div>
  );
}