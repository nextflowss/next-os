import { useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

const clients = [
  { name: "DS CELL", initials: "DS", sector: "Telefonia", since: "Desde 2022", color: "text-blue-400" },
  { name: "TOP FIT", initials: "TF", sector: "Fitness", since: "Desde 2022", color: "text-orange-400" },
  { name: "CLÍNICA PRIME", initials: "CP", sector: "Saúde & Estética", since: "Desde 2023", color: "text-next-pink" },
  { name: "MODO CERTO", initials: "MC", sector: "Educação", since: "Desde 2023", color: "text-next-cyan" },
  { name: "SABOR REAL", initials: "SR", sector: "Gastronomia", since: "Desde 2022", color: "text-yellow-400" },
  { name: "CONSTRUREX", initials: "CX", sector: "Construção Civil", since: "Desde 2023", color: "text-amber-500" },
  { name: "BELLA FORMA", initials: "BF", sector: "Beleza & Estética", since: "Desde 2024", color: "text-rose-400" },
  { name: "TECH MARANHÃO", initials: "TM", sector: "Tecnologia", since: "Desde 2024", color: "text-next-purple" },
  { name: "RX SPORTS", initials: "RX", sector: "Fitness", since: "Desde 2023", color: "text-red-400" },
  { name: "HUNT PRIME", initials: "HP", sector: "E-commerce", since: "Desde 2023", color: "text-green-400" },
  { name: "DAY DELIGHT", initials: "DD", sector: "Gastronomia", since: "Desde 2024", color: "text-pink-300" },
  { name: "GRILL MASTER", initials: "GM", sector: "Restaurante", since: "Desde 2024", color: "text-orange-500" },
];

function BrandItem({ client, isActive, onEnter, onLeave }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className="group flex flex-col items-center justify-center gap-4 py-10 px-6 cursor-default border-r border-b border-white/[0.05] last:border-r-0 relative"
    >
      {/* Logo mark */}
      <div
        className="flex flex-col items-center justify-center transition-all duration-500"
        style={{ opacity: isActive ? 1 : 0.22 }}
      >
        <span
          className={`text-3xl sm:text-4xl font-black tracking-tight transition-colors duration-500 ${
            isActive ? client.color : "text-white"
          }`}
        >
          {client.initials}
        </span>
        <span
          className="text-[9px] font-bold tracking-[0.25em] uppercase mt-1 transition-colors duration-500"
          style={{ color: isActive ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.15)" }}
        >
          {client.name}
        </span>
      </div>

      {/* Info on hover */}
      <div
        className="flex flex-col items-center gap-0.5 transition-all duration-400 overflow-hidden"
        style={{
          maxHeight: isActive ? "40px" : "0px",
          opacity: isActive ? 1 : 0,
        }}
      >
        <span className="text-white/30 text-[9px] uppercase tracking-[0.2em]">{client.sector}</span>
        <span className="text-white/20 text-[9px] tracking-widest">{client.since}</span>
      </div>
    </motion.div>
  );
}

export default function Clientes() {
  const [activeIdx, setActiveIdx] = useState(null);

  return (
    <div className="bg-black text-white min-h-screen">

      {/* Hero */}
      <section className="pt-32 pb-20 px-6 sm:px-10 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-next-cyan/6 to-transparent pointer-events-none" />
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
            <h1 className="text-5xl sm:text-6xl lg:text-8xl font-black leading-[0.95] tracking-tight mb-5">
              Quem cresce com<br />
              <span className="bg-gradient-to-r from-next-pink via-next-purple to-next-cyan bg-clip-text text-transparent">
                estratégia.
              </span>
            </h1>
            <p className="text-white/35 text-lg max-w-xl leading-relaxed">
              Algumas marcas e empresas que confiaram na Next para construir presença, performance e resultado real.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Brand grid */}
      <section className="pb-16 px-6 sm:px-10">
        <div className="max-w-5xl mx-auto">
          <motion.div
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="border border-white/[0.05] rounded-3xl overflow-hidden"
          >
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6">
              {clients.map((c, i) => (
                <BrandItem
                  key={i}
                  client={c}
                  isActive={activeIdx === i}
                  onEnter={() => setActiveIdx(i)}
                  onLeave={() => setActiveIdx(null)}
                />
              ))}
            </div>
          </motion.div>

          <motion.p
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            className="text-white/15 text-xs text-center mt-6 tracking-widest"
          >
            Passe o cursor sobre cada marca para ver mais
          </motion.p>
        </div>
      </section>

      {/* CTA */}
      <section className="py-24 px-6 sm:px-10 border-t border-white/[0.05] relative">
        <div className="absolute inset-0 bg-gradient-to-t from-next-pink/5 via-transparent to-transparent pointer-events-none" />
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