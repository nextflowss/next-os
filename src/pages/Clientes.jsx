import { useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

const clients = [
  { name: "DS CELL",       since: "Desde 2022", color: "#60a5fa", style: "font-black tracking-tight" },
  { name: "TOP FIT",       since: "Desde 2022", color: "#fb923c", style: "font-black tracking-widest" },
  { name: "CLÍNICA PRIME", since: "Desde 2023", color: "#e879a0", style: "font-bold tracking-tight" },
  { name: "MODO CERTO",    since: "Desde 2023", color: "#22d3ee", style: "font-black tracking-wide" },
  { name: "SABOR REAL",    since: "Desde 2022", color: "#facc15", style: "font-bold italic tracking-tight" },
  { name: "CONSTRUREX",    since: "Desde 2023", color: "#f59e0b", style: "font-black tracking-widest" },
  { name: "BELLA FORMA",   since: "Desde 2024", color: "#fb7185", style: "font-light tracking-[0.3em]" },
  { name: "TECH MARANHÃO", since: "Desde 2024", color: "#a78bfa", style: "font-black tracking-tight" },
  { name: "RX SPORTS",     since: "Desde 2023", color: "#f87171", style: "font-black italic tracking-widest" },
  { name: "HUNT PRIME",    since: "Desde 2023", color: "#4ade80", style: "font-bold tracking-wide" },
  { name: "DAY DELIGHT",   since: "Desde 2024", color: "#f9a8d4", style: "font-light tracking-[0.25em]" },
  { name: "GRILL MASTER",  since: "Desde 2024", color: "#fb923c", style: "font-black tracking-wide" },
];

function BrandLogo({ client, isActive, onEnter, onLeave }) {
  return (
    <div
      className="flex flex-col items-center justify-center py-10 px-4 cursor-default select-none"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      <motion.div
        animate={{
          filter: isActive ? "grayscale(0%) brightness(1)" : "grayscale(100%) brightness(0.4)",
        }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        className="flex flex-col items-center gap-2"
      >
        <span
          className={`text-lg sm:text-xl md:text-2xl uppercase transition-colors duration-350 ${client.style}`}
          style={{ color: isActive ? client.color : "white" }}
        >
          {client.name}
        </span>

        <motion.div
          animate={{ opacity: isActive ? 1 : 0, y: isActive ? 0 : -4 }}
          transition={{ duration: 0.25 }}
          className="flex flex-col items-center gap-0.5"
        >
          <span className="text-white/30 text-[9px] uppercase tracking-[0.22em]">{client.since}</span>
        </motion.div>
      </motion.div>
    </div>
  );
}

export default function Clientes() {
  const [activeIdx, setActiveIdx] = useState(null);

  return (
    <div className="bg-black text-white min-h-screen">

      {/* Hero */}
      <section className="pt-32 pb-12 px-6 sm:px-10 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-next-cyan/5 to-transparent pointer-events-none" />
        <div className="max-w-5xl mx-auto relative">
          <motion.div
            initial={{ opacity: 0, y: 36 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          >
            <p className="text-next-pink text-[10px] font-bold tracking-[0.28em] uppercase mb-5 flex items-center gap-3">
              <span className="w-6 h-px bg-next-pink" />
              Marcas
            </p>
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-black leading-[0.95] tracking-tight mb-5">
              Quem cresce com<br />
              <span className="bg-gradient-to-r from-next-pink via-next-purple to-next-cyan bg-clip-text text-transparent">
                estratégia.
              </span>
            </h1>
            <p className="text-white/35 text-base max-w-lg leading-relaxed">
              Marcas e empresas que confiaram na Next para construir presença, performance e resultado real.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Brand showcase */}
      <section className="py-16 px-6 sm:px-16 lg:px-24">
        <div className="max-w-5xl mx-auto">
          <motion.div
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8 }}
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-y-2 gap-x-0"
          >
            {clients.map((c, i) => (
              <BrandLogo
                key={i}
                client={c}
                isActive={activeIdx === i}
                onEnter={() => setActiveIdx(i)}
                onLeave={() => setActiveIdx(null)}
              />
            ))}
          </motion.div>

          <motion.p
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            className="text-white/10 text-[10px] text-center mt-8 tracking-[0.25em] uppercase"
          >
            Passe o cursor para revelar cada marca
          </motion.p>
        </div>
      </section>

      {/* Separator line */}
      <div className="max-w-5xl mx-auto px-6 sm:px-10">
        <div className="h-px bg-white/[0.05]" />
      </div>

      {/* CTA */}
      <section className="py-24 px-6 sm:px-10 relative">
        <div className="absolute inset-0 bg-gradient-to-t from-next-pink/4 via-transparent to-transparent pointer-events-none" />
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="max-w-xl mx-auto text-center relative"
        >
          <p className="text-white/25 text-sm mb-4">Quer fazer parte desse time?</p>
          <h2 className="text-3xl sm:text-4xl font-black mb-8 leading-tight">
            Sua marca merece estar aqui.
          </h2>
          <Link
            to="/quiz"
            className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-10 py-4 rounded-full transition-all hover:scale-105 shadow-xl shadow-next-pink/20"
          >
            Quero saber mais <ArrowRight className="w-4 h-4" />
          </Link>
        </motion.div>
      </section>
    </div>
  );
}