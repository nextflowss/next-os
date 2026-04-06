import { useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, ArrowRight } from "lucide-react";
import WorkDetailPanel from "./WorkDetailPanel";

// ─── Featured Card (central, dominant) ──────────────────────────────────────
function FeaturedWorkCard({ work, onClick }) {
  return (
    <motion.div
      layout
      layoutId={`work-card-${work.id}`}
      onClick={onClick}
      className="relative w-full cursor-pointer group select-none"
      style={{ height: "clamp(340px, 52vw, 540px)" }}
      whileHover={{ scale: 1.012, y: -4 }}
      transition={{ type: "spring", stiffness: 300, damping: 28 }}
    >
      {/* Outer glow */}
      <div className={`absolute -inset-px rounded-3xl bg-gradient-to-br ${work.cor} opacity-60 blur-xl pointer-events-none`} />

      {/* Card body */}
      <div className="force-dark-surface relative h-full w-full rounded-3xl overflow-hidden border border-white/10 group-hover:border-white/20 transition-colors duration-500">
        {/* Cover image */}
        <img
          src={work.capa}
          alt={work.nome_do_trabalho}
          loading="lazy"
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
        />

        {/* Layered scrim */}
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-transparent" />
        <div className={`absolute inset-0 bg-gradient-to-br ${work.cor} opacity-30 mix-blend-overlay`} />

        {/* Top: category badge */}
        <div className="absolute top-6 left-6 flex items-center gap-2">
          <span className="bg-black/50 backdrop-blur-md border border-white/10 text-white/70 text-[10px] uppercase tracking-[0.2em] px-3 py-1.5 rounded-full font-medium">
            {work.categoria}
          </span>
        </div>

        {/* Top right: tags */}
        <div className="absolute top-6 right-6 flex gap-2">
          {work.tags?.slice(0, 2).map(t => (
            <span key={t} className="bg-black/40 backdrop-blur-sm border border-white/[0.08] text-white/40 text-[9px] uppercase tracking-widest px-2.5 py-1 rounded-full">
              {t}
            </span>
          ))}
        </div>

        {/* Bottom: identity */}
        <div className="absolute bottom-0 left-0 right-0 p-7">
          <p className="text-white/40 text-xs uppercase tracking-[0.22em] mb-2">{work.cliente}</p>
          <h3 className="text-white font-black text-3xl md:text-4xl leading-none mb-3 group-hover:text-next-pink transition-colors duration-300">
            {work.nome_do_trabalho}
          </h3>
          <p className="text-white/50 text-sm leading-relaxed max-w-md line-clamp-2">{work.resumo}</p>

          {/* Metrics */}
          <div className="flex gap-6 mt-5">
            {work.metricas?.slice(0, 3).map(m => (
              <div key={m.label}>
                <div className="text-next-pink font-black text-lg leading-none">{m.valor}</div>
                <div className="text-white/30 text-[10px] mt-0.5 uppercase tracking-wide">{m.label}</div>
              </div>
            ))}
          </div>

          {/* CTA hint */}
          <div className="mt-5 inline-flex items-center gap-2 text-white/40 text-xs group-hover:text-next-cyan transition-colors duration-300">
            Ver case completo
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform duration-300" />
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// ─── Secondary Card (lateral, subdued) ───────────────────────────────────────
function SecondaryWorkCard({ work, onClick, side }) {
  const isLeft = side === "left";
  return (
    <motion.div
      onClick={onClick}
      className="relative flex-shrink-0 cursor-pointer group hidden sm:block"
      style={{ width: "clamp(160px, 18vw, 220px)", height: "clamp(240px, 36vw, 380px)" }}
      whileHover={{ scale: 1.04, opacity: 0.8 }}
      initial={{ opacity: 0.35, scale: 0.9, filter: "blur(3px) brightness(0.55)" }}
      animate={{ opacity: 0.38, scale: 0.9, filter: "blur(2.5px) brightness(0.52)" }}
      transition={{ type: "spring", stiffness: 200, damping: 30 }}
    >
      <div className="force-dark-surface relative h-full w-full rounded-2xl overflow-hidden border border-white/[0.06] group-hover:border-white/15 transition-colors duration-300">
        <img
          src={work.capa}
          alt={work.nome_do_trabalho}
          loading="lazy"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-4">
          <p className="text-white/25 text-[9px] uppercase tracking-widest mb-1">{work.categoria}</p>
          <h4 className="text-white/60 font-bold text-sm leading-tight">{work.nome_do_trabalho}</h4>
        </div>
      </div>
      {/* Edge fade toward center */}
      <div className={`absolute inset-y-0 ${isLeft ? "right-0" : "left-0"} w-1/2 bg-gradient-to-${isLeft ? "r" : "l"} from-transparent to-black/80 pointer-events-none rounded-2xl`} />
    </motion.div>
  );
}

// ─── Main Showcase Section ────────────────────────────────────────────────────
export default function WorksShowcaseSection({ works, showDetail = true, compact = false }) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [selectedWork, setSelectedWork] = useState(null);
  const n = works.length;

  const prev = useCallback(() => setActiveIdx(i => (i - 1 + n) % n), [n]);
  const next = useCallback(() => setActiveIdx(i => (i + 1) % n), [n]);

  const prevWork = works[(activeIdx - 1 + n) % n];
  const currentWork = works[activeIdx];
  const nextWork = works[(activeIdx + 1) % n];

  return (
    <>
      {/* Detail drawer */}
      <AnimatePresence>
        {selectedWork && (
          <WorkDetailPanel work={selectedWork} onClose={() => setSelectedWork(null)} />
        )}
      </AnimatePresence>

      <div className="relative">
        {/* Ambient glow */}
        <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[70%] h-[50%] bg-gradient-radial from-next-pink/12 to-transparent blur-3xl pointer-events-none`} />

        {/* ── Showcase row ── */}
        <div className="flex items-center justify-center gap-4 md:gap-6 px-4 md:px-8">
          {/* Left secondary */}
          <SecondaryWorkCard
            work={prevWork}
            side="left"
            onClick={prev}
          />

          {/* Central featured */}
          <div className="flex-1 min-w-0 max-w-[680px]">
            <AnimatePresence mode="wait">
              <motion.div
                key={currentWork.id}
                initial={{ opacity: 0, scale: 0.95, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: -12 }}
                transition={{ type: "spring", stiffness: 300, damping: 30 }}
              >
                <FeaturedWorkCard
                  work={currentWork}
                  onClick={() => setSelectedWork(currentWork)}
                />
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Right secondary */}
          <SecondaryWorkCard
            work={nextWork}
            side="right"
            onClick={next}
          />
        </div>

        {/* ── Navigation ── */}
        <div className="flex items-center justify-center gap-6 mt-8">
          {/* Prev arrow */}
          <button
            onClick={prev}
            className="w-10 h-10 rounded-full border border-white/10 bg-white/[0.03] hover:bg-white/8 hover:border-white/20 flex items-center justify-center text-white/40 hover:text-white transition-all"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {/* Dots */}
          <div className="flex gap-2">
            {works.map((_, i) => (
              <button
                key={i}
                onClick={() => setActiveIdx(i)}
                className={`rounded-full transition-all duration-300 ${
                  i === activeIdx
                    ? "w-6 h-1.5 bg-next-pink"
                    : "w-1.5 h-1.5 bg-white/20 hover:bg-white/40"
                }`}
              />
            ))}
          </div>

          {/* Next arrow */}
          <button
            onClick={next}
            className="w-10 h-10 rounded-full border border-white/10 bg-white/[0.03] hover:bg-white/8 hover:border-white/20 flex items-center justify-center text-white/40 hover:text-white transition-all"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* ── Detail block below ── */}
        {showDetail && (
          <AnimatePresence mode="wait">
            <motion.div
              key={currentWork.id + "-detail"}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1], delay: 0.08 }}
              className="mt-16 mx-4 md:mx-8 lg:mx-auto max-w-5xl"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12 items-center">
                {/* Left: image */}
                <div className="relative aspect-[4/3] rounded-2xl overflow-hidden border border-white/[0.07]">
                  <img
                    src={currentWork.capa}
                    alt={currentWork.nome_do_trabalho}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                  <div className={`absolute inset-0 bg-gradient-to-tr ${currentWork.cor} opacity-30 mix-blend-overlay`} />
                </div>

                {/* Right: description */}
                <div className="flex flex-col gap-5">
                  <div>
                    <p className="text-next-pink text-[10px] font-bold uppercase tracking-[0.22em] mb-2">{currentWork.categoria}</p>
                    <h3 className="text-white font-black text-2xl md:text-3xl leading-tight mb-3">{currentWork.nome_do_trabalho}</h3>
                    <p className="text-white/50 text-sm leading-relaxed">{currentWork.desafio}</p>
                  </div>

                  {/* Metrics */}
                  <div className="grid grid-cols-3 gap-3">
                    {currentWork.metricas?.map(m => (
                      <div key={m.label} className="bg-white/[0.03] border border-white/[0.07] rounded-xl p-3 text-center">
                        <div className="text-next-pink font-black text-xl leading-none">{m.valor}</div>
                        <div className="text-white/30 text-[9px] uppercase tracking-wide mt-1">{m.label}</div>
                      </div>
                    ))}
                  </div>

                  {/* Services */}
                  <div className="flex flex-wrap gap-2">
                    {currentWork.servicos_prestados?.map(s => (
                      <span key={s} className="text-xs text-white/40 border border-white/[0.08] px-3 py-1 rounded-full">{s}</span>
                    ))}
                  </div>

                  {/* CTAs */}
                  <div className="flex flex-wrap gap-3 mt-1">
                    <button
                      onClick={() => setSelectedWork(currentWork)}
                      className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-5 py-2.5 rounded-xl text-sm transition-all hover:scale-[1.02] hover:shadow-lg hover:shadow-next-pink/20"
                    >
                      Ver case completo <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <a
                      href="https://wa.me/5598991733625"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 bg-white/[0.04] hover:bg-white/8 border border-white/10 text-white/70 hover:text-white font-medium px-5 py-2.5 rounded-xl text-sm transition-all"
                    >
                      Falar no WhatsApp
                    </a>
                  </div>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        )}
      </div>
    </>
  );
}