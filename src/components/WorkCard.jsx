import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";

export default function WorkCard({ work, onClick, style, className = "" }) {
  return (
    <motion.div
      onClick={onClick}
      style={style}
      className={`relative cursor-pointer group flex-shrink-0 ${className}`}
      whileHover={{ scale: 1.03, zIndex: 10 }}
      transition={{ type: "spring", stiffness: 300, damping: 25 }}
    >
      {/* Card body */}
      <div
        className={`relative rounded-2xl overflow-hidden bg-gradient-to-br ${work.color} border border-white/8 h-full w-full`}
        style={{ boxShadow: "0 0 0 0 transparent" }}
      >
        {/* Gradient overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent z-10" />

        {/* Hover border glow */}
        <div className="absolute inset-0 rounded-2xl border border-transparent group-hover:border-white/25 transition-all duration-500 z-20 pointer-events-none" />

        {/* Arrow icon */}
        <div className="absolute top-4 right-4 z-30 opacity-0 group-hover:opacity-100 transition-all duration-300">
          <div className="w-9 h-9 bg-white/10 backdrop-blur-md rounded-full flex items-center justify-center border border-white/20">
            <ArrowUpRight className="w-4 h-4 text-white" />
          </div>
        </div>

        {/* Decorative element */}
        <div className="absolute inset-0 z-0">
          <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-32 h-32 rounded-full bg-white/5 blur-2xl" />
        </div>

        {/* Content */}
        <div className="absolute bottom-0 left-0 right-0 p-5 z-20">
          <div className="flex flex-wrap gap-1.5 mb-2">
            {work.tags?.slice(0, 2).map(t => (
              <span key={t} className="bg-black/40 backdrop-blur-sm text-white/50 text-[10px] px-2 py-0.5 rounded-full border border-white/10">
                {t}
              </span>
            ))}
          </div>
          <p className="text-white/40 text-[10px] uppercase tracking-widest mb-0.5">{work.category}</p>
          <h3 className="text-white font-black text-base sm:text-lg leading-tight group-hover:text-next-pink transition-colors duration-300">
            {work.client}
          </h3>
        </div>
      </div>
    </motion.div>
  );
}