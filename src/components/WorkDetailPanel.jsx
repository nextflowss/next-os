import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { Link } from "react-router-dom";
import { getGoogleDrivePreviewUrl, isGoogleDrivePreviewUrl } from "@/lib/google-drive-media";
import { getInstagramEmbedUrl } from "@/lib/instagram-media";

function formatMetric(value, available = true) {
  return available ? Number(value || 0).toLocaleString("pt-BR") : "—";
}

function parseMediaDiagnostics(media) {
  try {
    return JSON.parse(media?.metricas_json || "{}") || {};
  } catch {
    return {};
  }
}

function isMetricAvailable(media, metric) {
  if (!media) return true;
  return parseMediaDiagnostics(media).available?.[metric] !== false;
}


function getMediaMetrics(media) {
  if (!media) return [];

  const diagnostics = parseMediaDiagnostics(media);
  const interactions = Number(media.total_interactions || 0)
    || Number(media.likes || 0)
      + Number(media.comments || 0)
      + Number(media.saved || 0)
      + Number(media.shares || 0);
  const interactionsAvailable = diagnostics.available?.total_interactions !== false
    || diagnostics.available?.likes === true
    || diagnostics.available?.comments === true;

  return [
    { label: "Views", value: Number(media.views || 0), available: isMetricAvailable(media, "views") },
    { label: "Alcance", value: Number(media.reach || 0), available: isMetricAvailable(media, "reach") },
    { label: "Interações", value: interactions, available: interactionsAvailable },
  ];
}

export default function WorkDetailPanel({ work, onClose }) {
  const [mediaIndex, setMediaIndex] = useState(0);
  const mediaItems = useMemo(() => (Array.isArray(work?.media) ? work.media : []), [work]);
  const currentMedia = mediaItems[mediaIndex] || null;
  const mediaMetrics = getMediaMetrics(currentMedia);

  useEffect(() => {
    setMediaIndex(0);
  }, [work?.id]);

  useEffect(() => {
    if (!work) return undefined;
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "none";

    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
    };
  }, [work]);

  if (!work) return null;

  const hasMultipleMedia = mediaItems.length > 1;
  const goPrev = () => setMediaIndex((index) => (index - 1 + mediaItems.length) % mediaItems.length);
  const goNext = () => setMediaIndex((index) => (index + 1) % mediaItems.length);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      className="fixed inset-0 z-[300] flex items-center justify-center overflow-hidden p-0 sm:p-4 md:p-6"
      style={{ backgroundColor: "rgba(0,0,0,0.9)", backdropFilter: "blur(18px)" }}
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 30, opacity: 0, scale: 0.985 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 30, opacity: 0, scale: 0.985 }}
        transition={{ type: "spring", stiffness: 300, damping: 32 }}
        className="force-dark-surface relative flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-[#080808] sm:h-[96dvh] sm:max-w-7xl sm:rounded-3xl sm:border sm:border-white/[0.08]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex flex-shrink-0 items-center justify-between gap-4 border-b border-white/[0.06] px-4 py-4 sm:px-6 lg:px-8">
          <div className="min-w-0">
            <p className="mb-1 text-[9px] font-bold uppercase tracking-[0.24em] text-next-pink sm:text-[10px]">
              {work.categoria}
            </p>
            <h2 className="truncate text-xl font-black leading-tight text-white sm:text-2xl lg:text-3xl">
              {work.nome_do_trabalho}
            </h2>
          </div>

          <button
            onClick={onClose}
            aria-label="Fechar case"
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-white/55 transition-all hover:border-white/25 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden">
          <div className="grid min-h-full grid-cols-1 lg:h-full lg:grid-cols-[minmax(0,1.55fr)_minmax(330px,0.75fr)]">
            <section className="flex min-h-[62dvh] flex-col border-b border-white/[0.06] bg-black lg:min-h-0 lg:border-b-0 lg:border-r">
              <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3 py-4 sm:px-6 sm:py-6">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentMedia?.id || `cover-${work.id}`}
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={{ duration: 0.24 }}
                    className="relative h-full max-h-[72dvh] w-full max-w-[430px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#050505] shadow-2xl shadow-black/50"
                    style={{ aspectRatio: "9 / 16" }}
                  >
                    {currentMedia?.tipo_midia === "video" && currentMedia?.media_url && isGoogleDrivePreviewUrl(currentMedia.media_url) ? (
                      <iframe
                        key={currentMedia.id}
                        src={getGoogleDrivePreviewUrl(currentMedia.media_url)}
                        title={`Vídeo: ${work.nome_do_trabalho}`}
                        allow="autoplay; fullscreen"
                        allowFullScreen
                        className="h-full w-full border-0"
                      />
                    ) : currentMedia?.origem === "instagram" && getInstagramEmbedUrl(currentMedia?.permalink) ? (
                      <iframe
                        key={currentMedia.id}
                        src={getInstagramEmbedUrl(currentMedia.permalink)}
                        title={`Instagram: ${work.nome_do_trabalho}`}
                        allow="autoplay; encrypted-media; fullscreen"
                        allowFullScreen
                        loading="lazy"
                        className="h-full w-full border-0 bg-black"
                      />
                    ) : currentMedia?.tipo_midia === "video" && currentMedia?.media_url ? (
                      <video
                        key={currentMedia.id}
                        src={currentMedia.media_url}
                        poster={currentMedia.thumbnail_url || work.capa}
                        controls
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <>
                        <img
                          src={currentMedia?.thumbnail_url || currentMedia?.media_url || work.capa}
                          alt={work.nome_do_trabalho}
                          className="h-full w-full object-cover"
                        />
                        {currentMedia?.permalink && (
                          <a
                            href={currentMedia.permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Ver este conteúdo no Instagram"
                            className="absolute inset-x-5 bottom-5 inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 bg-black/75 px-4 py-3 text-sm font-semibold text-white backdrop-blur-md transition-colors hover:border-next-pink/60 hover:bg-black/90"
                          >
                            Ver no Instagram <ExternalLink className="h-4 w-4" />
                          </a>
                        )}
                      </>
                    )}
                  </motion.div>
                </AnimatePresence>

                {hasMultipleMedia && (
                  <>
                    <button
                      onClick={goPrev}
                      aria-label="Vídeo anterior"
                      className="absolute left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-black/65 text-white/65 backdrop-blur-md transition-all hover:border-white/25 hover:text-white sm:left-6"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      onClick={goNext}
                      aria-label="Próximo vídeo"
                      className="absolute right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-black/65 text-white/65 backdrop-blur-md transition-all hover:border-white/25 hover:text-white sm:right-6"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}
              </div>

              {mediaItems.length > 0 && (
                <div
                  className="flex flex-shrink-0 items-center gap-2 overflow-x-auto border-t border-white/[0.06] px-4 py-3 sm:px-6"
                  style={{ scrollbarWidth: "none" }}
                >
                  {mediaItems.map((media, index) => (
                    <button
                      key={media.id}
                      onClick={() => setMediaIndex(index)}
                      className={`relative h-16 w-11 flex-shrink-0 overflow-hidden rounded-lg border transition-all ${
                        index === mediaIndex
                          ? "border-next-pink ring-1 ring-next-pink"
                          : "border-white/10 opacity-45 hover:opacity-80"
                      }`}
                      aria-label={`Abrir conteúdo ${index + 1}`}
                    >
                      <img
                        src={media.thumbnail_url || (isGoogleDrivePreviewUrl(media.media_url) ? work.capa : media.media_url) || work.capa}
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                        onError={(event) => {
                          if (work.capa && event.currentTarget.src !== work.capa) event.currentTarget.src = work.capa;
                        }}
                      />
                    </button>
                  ))}
                  <div className="ml-2 whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.18em] text-white/30">
                    {mediaIndex + 1} / {mediaItems.length}
                  </div>
                </div>
              )}
            </section>

            <aside className="flex min-h-0 flex-col bg-[#0a0a0a] lg:overflow-y-auto">
              <div className="flex-1 space-y-6 px-5 py-6 sm:px-7 lg:px-8 lg:py-8">
                <div>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.22em] text-white/30">
                    {currentMedia ? `Conteúdo ${mediaIndex + 1} de ${mediaItems.length}` : "Apresentação do case"}
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-white/55">
                    {currentMedia?.legenda || work.solucao || work.resumo || work.desafio}
                  </p>
                </div>

                {currentMedia ? (
                  <div>
                    <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.2em] text-next-pink">
                      Métricas deste conteúdo
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {mediaMetrics.map((metric) => (
                        <div
                          key={metric.label}
                          className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-2 py-3 text-center"
                        >
                          <div className="text-base font-black leading-none text-next-pink sm:text-lg">
                            {formatMetric(metric.value, metric.available)}
                          </div>
                          <div className="mt-1 text-[8px] uppercase tracking-wide text-white/30 sm:text-[9px]">
                            {metric.label}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                      {[
                        ["Curtidas", currentMedia.likes, "likes"],
                        ["Comentários", currentMedia.comments, "comments"],
                        ["Salvos", currentMedia.saved, "saved"],
                        ["Compart.", currentMedia.shares, "shares"],
                      ].map(([label, value, metric]) => (
                        <div key={label} className="rounded-lg bg-white/[0.025] px-1.5 py-2">
                          <div className="text-xs font-bold text-white/70">{formatMetric(value, isMetricAvailable(currentMedia, metric))}</div>
                          <div className="mt-0.5 text-[7px] uppercase tracking-wide text-white/25">{label}</div>
                        </div>
                      ))}
                    </div>

                    {currentMedia.permalink && (
                      <a
                        href={currentMedia.permalink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white/45 transition-colors hover:text-next-cyan"
                      >
                        Ver publicação original <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                ) : work.metricas?.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2">
                    {work.metricas.slice(0, 3).map((metric) => (
                      <div
                        key={metric.label}
                        className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-2 py-3 text-center"
                      >
                        <div className="text-lg font-black leading-none text-next-pink">{metric.valor}</div>
                        <div className="mt-1 text-[9px] uppercase tracking-wide text-white/30">{metric.label}</div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {work.resultados && (
                  <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] p-4">
                    <p className="mb-2 text-[9px] font-bold uppercase tracking-[0.2em] text-next-cyan">Resultado do case</p>
                    <p className="text-sm leading-relaxed text-white/55">{work.resultados}</p>
                  </div>
                )}

                {work.servicos_prestados?.length > 0 && (
                  <div>
                    <p className="mb-3 text-[9px] font-bold uppercase tracking-[0.2em] text-white/25">Entregas</p>
                    <div className="flex flex-wrap gap-1.5">
                      {work.servicos_prestados.map((service) => (
                        <span
                          key={service}
                          className="rounded-full border border-white/[0.08] px-2.5 py-1 text-[10px] text-white/35"
                        >
                          {service}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-shrink-0 gap-2 border-t border-white/[0.06] px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-7 lg:px-8">
                <Link
                  to="/quiz"
                  onClick={onClose}
                  className="group flex flex-1 items-center justify-center gap-2 rounded-xl bg-next-pink px-4 py-3.5 text-sm font-bold text-white transition-all hover:bg-next-pink/90"
                >
                  Quero resultado assim
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              </div>
            </aside>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
