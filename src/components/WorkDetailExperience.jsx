import { motion, AnimatePresence } from "framer-motion";
import { X, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

export default function WorkDetailExperience({ work, onClose }) {
  if (!work) return null;

  return (
    <AnimatePresence>
      <motion.div
        key="overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.3 }}
        className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-6"
        onClick={onClose}
      >
        <motion.div
          key="panel"
          initial={{ y: 80, opacity: 0, scale: 0.97 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 80, opacity: 0, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 280, damping: 28 }}
          className="relative w-full sm:max-w-2xl bg-[#080808] border border-white/10 rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[92vh] flex flex-col"
          onClick={e => e.stopPropagation()}
        >
          {/* Header / Hero */}
          <div className={`relative h-52 sm:h-64 bg-gradient-to-br ${work.color} flex-shrink-0`}>
            <div className="absolute inset-0 bg-gradient-to-t from-[#080808] via-black/30 to-transparent" />
            <button
              onClick={onClose}
              className="absolute top-5 right-5 z-10 w-9 h-9 bg-black/40 backdrop-blur-sm rounded-full flex items-center justify-center border border-white/10 text-white/70 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="absolute bottom-0 left-0 p-7">
              <p className="text-white/50 text-xs uppercase tracking-widest mb-1">{work.category}</p>
              <h2 className="text-3xl sm:text-4xl font-black text-white">{work.client}</h2>
            </div>
          </div>

          {/* Tags */}
          <div className="px-7 pt-5 flex flex-wrap gap-2 flex-shrink-0">
            {work.tags?.map(t => (
              <span key={t} className="bg-white/5 border border-white/10 text-white/50 text-xs px-3 py-1 rounded-full">{t}</span>
            ))}
          </div>

          {/* Scrollable content */}
          <div className="flex-1 overflow-y-auto px-7 py-5 space-y-6">
            {work.challenge && (
              <div>
                <p className="text-next-pink text-[10px] font-bold uppercase tracking-widest mb-2">Desafio</p>
                <p className="text-white/60 text-sm leading-relaxed">{work.challenge}</p>
              </div>
            )}
            {work.solution && (
              <div>
                <p className="text-next-cyan text-[10px] font-bold uppercase tracking-widest mb-2">Solução</p>
                <p className="text-white/60 text-sm leading-relaxed">{work.solution}</p>
              </div>
            )}
            {work.services?.length > 0 && (
              <div>
                <p className="text-white/30 text-[10px] font-bold uppercase tracking-widest mb-3">Serviços</p>
                <div className="flex flex-wrap gap-2">
                  {work.services.map(s => (
                    <span key={s} className="bg-next-pink/10 border border-next-pink/20 text-next-pink text-xs px-3 py-1 rounded-full">{s}</span>
                  ))}
                </div>
              </div>
            )}
            {work.results && (
              <div className="bg-white/[0.03] border border-white/8 rounded-2xl p-5">
                <p className="text-white/30 text-[10px] font-bold uppercase tracking-widest mb-2">Resultados</p>
                <p className="text-white font-semibold text-sm leading-relaxed">{work.results}</p>
              </div>
            )}
          </div>

          {/* CTA */}
          <div className="px-7 py-5 border-t border-white/5 flex-shrink-0">
            <Link
              to="/quiz"
              onClick={onClose}
              className="w-full flex items-center justify-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-6 py-3.5 rounded-xl text-sm transition-all hover:scale-[1.02] shadow-lg shadow-next-pink/20"
            >
              Quero algo assim <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}