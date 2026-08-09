import { useEffect } from "react";
import { motion } from "framer-motion";
import { X, ArrowRight, ExternalLink, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";

export default function WorkDetailPanel({ work, onClose }) {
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

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      className="fixed inset-0 z-[300] flex items-end justify-center overflow-hidden overscroll-none p-0 md:items-center md:p-6"
      style={{ backgroundColor: "rgba(0,0,0,0.8)", backdropFilter: "blur(16px)", touchAction: "manipulation" }}
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 60, opacity: 0, scale: 0.97 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 60, opacity: 0, scale: 0.97 }}
        transition={{ type: "spring", stiffness: 300, damping: 32 }}
        className="force-dark-surface relative flex h-[92dvh] min-h-0 w-full flex-col overflow-hidden rounded-t-3xl border border-white/[0.08] md:h-auto md:max-h-[92dvh] md:max-w-2xl md:rounded-3xl"
        style={{ background: "#080808" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Hero */}
        <div className="relative flex-shrink-0 overflow-hidden" style={{ height: 240 }}>
          <img
            src={work.capa}
            alt={work.nome_do_trabalho}
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className={`absolute inset-0 bg-gradient-to-br ${work.cor} opacity-50 mix-blend-overlay`} />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080808] via-black/40 to-transparent" />

          <button
            onClick={onClose}
            className="absolute top-4 right-4 z-10 w-9 h-9 rounded-2xl bg-black/50 backdrop-blur-md border border-white/10 flex items-center justify-center text-white/50 hover:text-white hover:border-white/20 transition-all"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="absolute bottom-0 left-0 p-7 z-10">
            <p className="text-white/40 text-[10px] uppercase tracking-[0.22em] mb-1">{work.categoria}</p>
            <h2 className="text-3xl font-black text-white leading-none">{work.nome_do_trabalho}</h2>
          </div>
        </div>

        {/* Tags */}
        <div className="px-7 pt-5 pb-1 flex flex-wrap gap-2 flex-shrink-0">
          {work.tags?.map(t => (
            <span key={t} className="bg-white/[0.04] border border-white/[0.08] text-white/40 text-xs px-3 py-1.5 rounded-full">
              {t}
            </span>
          ))}
        </div>

        {/* Body */}
        <div
          className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-5 py-5 space-y-6 sm:px-7"
          style={{ scrollbarWidth: "none", WebkitOverflowScrolling: "touch" }}
        >
          {work.media?.length > 0 && (
            <div>
              <Label accent="text-white/30">Conteúdos do case</Label>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {work.media.slice(0, 6).map((media) => {
                  return (
                    <div key={media.id} className="relative aspect-[9/16] max-h-[560px] overflow-hidden rounded-2xl border border-white/[0.08] bg-black">
                      {media.tipo_midia === "video" && media.media_url ? (
                        <video src={media.media_url} poster={media.thumbnail_url || work.capa} controls playsInline preload="metadata" className="h-full w-full object-contain" />
                      ) : (
                        <img src={media.media_url || media.thumbnail_url || work.capa} alt={work.nome_do_trabalho} className="h-full w-full object-cover" loading="lazy" />
                      )}
                      {media.permalink && <a href={media.permalink} target="_blank" rel="noopener noreferrer" className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 text-[10px] font-bold text-white/80 backdrop-blur-md hover:text-white">Instagram <ExternalLink className="h-3 w-3" /></a>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {work.desafio && (
            <Block label="Desafio" accent="text-next-pink">{work.desafio}</Block>
          )}
          {work.solucao && (
            <Block label="Solução" accent="text-next-cyan">{work.solucao}</Block>
          )}
          {work.servicos_prestados?.length > 0 && (
            <div>
              <Label accent="text-white/30">Serviços entregues</Label>
              <div className="flex flex-wrap gap-2 mt-3">
                {work.servicos_prestados.map(s => (
                  <span key={s} className="bg-next-pink/[0.08] border border-next-pink/20 text-next-pink text-xs px-3.5 py-1.5 rounded-full font-medium">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}
          {work.metricas?.length > 0 && (
            <div className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-gradient-to-br from-white/[0.03] to-transparent p-5">
              <TrendingUp className="absolute top-4 right-4 w-10 h-10 text-next-cyan opacity-10" />
              <Label accent="text-white/30">Resultados</Label>
              <p className="text-white font-semibold text-sm leading-relaxed mt-2 mb-4">{work.resultados}</p>
              <div className="grid grid-cols-3 gap-3">
                {work.metricas.map(m => (
                  <div key={m.label} className="text-center">
                    <div className="text-next-pink font-black text-xl">{m.valor}</div>
                    <div className="text-white/30 text-[9px] uppercase tracking-wide mt-1">{m.label}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* CTA */}
        <div className="flex flex-shrink-0 gap-3 border-t border-white/[0.05] px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-7 sm:py-5">
          <Link
            to="/quiz"
            onClick={onClose}
            className="flex-1 group flex items-center justify-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-bold py-3.5 rounded-2xl text-sm transition-all hover:shadow-lg hover:shadow-next-pink/20 hover:scale-[1.01]"
          >
            Quero resultados assim
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </Link>
          <a
            href="https://wa.me/5598991733625"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="flex items-center justify-center gap-2 bg-white/[0.04] border border-white/10 text-white/60 hover:text-white hover:border-white/20 font-medium px-5 py-3.5 rounded-2xl text-sm transition-all"
          >
            WhatsApp
          </a>
        </div>
      </motion.div>
    </motion.div>
  );
}

function Block({ label, accent, children }) {
  return (
    <div>
      <Label accent={accent}>{label}</Label>
      <p className="text-white/55 text-sm leading-relaxed mt-2" style={{ color: 'inherit' }}>{children}</p>
    </div>
  );
}

function Label({ accent, children }) {
  return <p className={`${accent} text-[10px] font-bold uppercase tracking-[0.2em]`}>{children}</p>;
}