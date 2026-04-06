import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";

const ACCENT_PATTERNS = [
  { orb1: "top-[-20%] right-[-10%]", orb2: "bottom-[20%] left-[-15%]" },
  { orb1: "top-[10%] left-[-20%]", orb2: "bottom-[-10%] right-[-5%]" },
  { orb1: "top-[-15%] left-[30%]", orb2: "bottom-[30%] right-[-20%]" },
];

export default function WorkCard({ work, cardH = 360, mobile = false }) {
  const pattern = ACCENT_PATTERNS[
    (work.id ?? work.client?.charCodeAt(0) ?? 0) % ACCENT_PATTERNS.length
  ];

  return (
    <motion.div
      layoutId={`card-bg-${work.id}`}
      className="force-dark-surface relative rounded-3xl overflow-hidden group"
      style={{ height: cardH, width: "100%" }}
      whileHover={!mobile ? { scale: 1.025, y: -4 } : {}}
      transition={{ type: "spring", stiffness: 350, damping: 28 }}
    >
      {/* Gradient base */}
      <div className={`absolute inset-0 bg-gradient-to-br ${work.color}`} />

      {/* Decorative orbs */}
      <div className={`absolute ${pattern.orb1} w-64 h-64 rounded-full bg-white/8 blur-3xl pointer-events-none`} />
      <div className={`absolute ${pattern.orb2} w-48 h-48 rounded-full bg-white/5 blur-2xl pointer-events-none`} />

      {/* Subtle grain texture */}
      <div
        className="absolute inset-0 opacity-[0.04] pointer-events-none"
        style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")", backgroundSize: "120px" }}
      />

      {/* Scrim — bottom heavy */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/25 to-transparent" />

      {/* Border */}
      <div className="absolute inset-0 rounded-3xl border border-white/[0.07] group-hover:border-white/20 transition-colors duration-500 pointer-events-none" />

      {/* Top-right action icon */}
      <motion.div
        className="absolute top-5 right-5 z-10"
        initial={{ opacity: 0, scale: 0.8 }}
        whileHover={{ opacity: 1, scale: 1 }}
      >
        <div className="w-10 h-10 rounded-2xl bg-white/10 backdrop-blur-xl border border-white/15 flex items-center justify-center">
          <ArrowUpRight className="w-4 h-4 text-white" />
        </div>
      </motion.div>

      {/* Client initial watermark */}
      <div className="absolute top-6 left-6 text-white/[0.06] font-black text-8xl leading-none select-none pointer-events-none">
        {work.client?.charAt(0)}
      </div>

      {/* Content */}
      <div className="absolute bottom-0 left-0 right-0 p-6 z-10">
        {/* Tags */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {work.tags?.slice(0, 2).map(t => (
            <span
              key={t}
              className="bg-black/50 backdrop-blur-sm text-white/50 text-[10px] px-2.5 py-1 rounded-full border border-white/[0.08] tracking-wide"
            >
              {t}
            </span>
          ))}
        </div>

        <p className="text-white/35 text-[10px] uppercase tracking-[0.2em] mb-1 font-medium">
          {work.category}
        </p>

        <h3 className="text-white font-black text-xl leading-tight group-hover:text-next-pink transition-colors duration-300">
          {work.client}
        </h3>

        {/* Result teaser */}
        {work.results && (
          <p className="text-white/25 text-xs mt-2 leading-snug line-clamp-1 group-hover:text-white/45 transition-colors duration-300">
            {work.results}
          </p>
        )}
      </div>
    </motion.div>
  );
}