import { motion } from "framer-motion";
import { X, ArrowRight, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";

const overlayVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.25 } },
  exit: { opacity: 0, transition: { duration: 0.2, delay: 0.1 } },
};

const panelVariants = {
  hidden: { y: "100%", opacity: 0 },
  show: { y: 0, opacity: 1, transition: { type: "spring", stiffness: 300, damping: 32, mass: 0.9 } },
  exit: { y: "100%", opacity: 0, transition: { type: "spring", stiffness: 400, damping: 38 } },
};

const panelDesktopVariants = {
  hidden: { scale: 0.9, opacity: 0, y: 20 },
  show: { scale: 1, opacity: 1, y: 0, transition: { type: "spring", stiffness: 320, damping: 30 } },
  exit: { scale: 0.93, opacity: 0, y: 20, transition: { duration: 0.18 } },
};

const contentVariants = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { delay: 0.18, duration: 0.35, ease: [0.16, 1, 0.3, 1] } },
};

export default function WorkDetailExperience({ work, onClose }) {
  if (!work) return null;

  return (
    <motion.div
      key="overlay"
      variants={overlayVariants}
      initial="hidden"
      animate="show"
      exit="exit"
      className="fixed inset-0 z-[300] flex items-end md:items-center justify-center p-0 md:p-6"
      style={{ backgroundColor: "rgba(0,0,0,0.75)", backdropFilter: "blur(12px)" }}
      onClick={onClose}
    >
      {/* Panel — mobile: sheet, desktop: centered modal */}
      <motion.div
        key="panel"
        layoutId={`card-bg-${work.id}`}
        variants={typeof window !== "undefined" && window.innerWidth >= 768 ? panelDesktopVariants : panelVariants}
        className="force-dark-surface relative w-full md:max-w-xl md:w-full rounded-t-3xl md:rounded-3xl overflow-hidden flex flex-col"
        style={{ maxHeight: "92dvh", background: "#0a0a0a" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Hero gradient header */}
        <motion.div
          className={`relative flex-shrink-0 bg-gradient-to-br ${work.color}`}
          style={{ height: 220 }}
        >
          {/* Layered scrim */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a0a] via-black/20 to-transparent" />

          {/* Close */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 z-20 w-10 h-10 rounded-2xl bg-black/40 backdrop-blur-md border border-white/10 flex items-center justify-center text-white/60 hover:text-white hover:border-white/20 transition-all"
          >
            <X className="w-4 h-4" />
          </button>

          {/* Client letter watermark */}
          <div className="absolute top-0 right-20 text-white/[0.05] font-black text-[140px] leading-none select-none pointer-events-none">
            {work.client?.charAt(0)}
          </div>

          {/* Identity */}
          <div className="absolute bottom-0 left-0 p-7 z-10">
            <p className="text-white/40 text-[10px] uppercase tracking-[0.22em] font-medium mb-1">
              {work.category}
            </p>
            <h2 className="text-3xl md:text-4xl font-black text-white leading-none">
              {work.client}
            </h2>
          </div>
        </motion.div>

        {/* Tags */}
        <motion.div variants={contentVariants} initial="hidden" animate="show" className="px-7 pt-5 pb-1 flex flex-wrap gap-2 flex-shrink-0">
          {work.tags?.map(t => (
            <span key={t} className="bg-white/[0.04] border border-white/[0.08] text-white/40 text-xs px-3 py-1.5 rounded-full tracking-wide">
              {t}
            </span>
          ))}
        </motion.div>

        {/* Scrollable body */}
        <motion.div
          variants={contentVariants}
          initial="hidden"
          animate="show"
          className="flex-1 overflow-y-auto px-7 py-5 space-y-7"
          style={{ scrollbarWidth: "none" }}
        >
          {work.challenge && (
            <Section label="Desafio" accent="text-next-pink">
              {work.challenge}
            </Section>
          )}

          {work.solution && (
            <Section label="Solução" accent="text-next-cyan">
              {work.solution}
            </Section>
          )}

          {work.services?.length > 0 && (
            <div>
              <Label accent="text-white/30">Serviços entregues</Label>
              <div className="flex flex-wrap gap-2 mt-3">
                {work.services.map(s => (
                  <span key={s} className="bg-next-pink/[0.08] border border-next-pink/20 text-next-pink text-xs px-3.5 py-1.5 rounded-full font-medium">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          )}

          {work.results && (
            <div className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-gradient-to-br from-white/[0.04] to-transparent p-5">
              <div className="absolute top-3 right-3 opacity-20">
                <TrendingUp className="w-12 h-12 text-next-cyan" />
              </div>
              <Label accent="text-white/30">Resultados</Label>
              <p className="text-white font-bold text-base leading-relaxed mt-2">
                {work.results}
              </p>
            </div>
          )}
        </motion.div>

        {/* CTA */}
        <div className="flex-shrink-0 px-7 py-5 border-t border-white/[0.05]">
          <Link
            to="/quiz"
            onClick={onClose}
            className="group w-full flex items-center justify-center gap-2.5 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-6 py-4 rounded-2xl text-sm transition-all hover:shadow-xl hover:shadow-next-pink/20 hover:scale-[1.02] active:scale-[0.99]"
          >
            Quero resultados assim
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>
      </motion.div>
    </motion.div>
  );
}

function Section({ label, accent, children }) {
  return (
    <div>
      <Label accent={accent}>{label}</Label>
      <p className="text-white/55 text-sm leading-relaxed mt-2">{children}</p>
    </div>
  );
}

function Label({ accent, children }) {
  return (
    <p className={`${accent} text-[10px] font-bold uppercase tracking-[0.2em]`}>
      {children}
    </p>
  );
}