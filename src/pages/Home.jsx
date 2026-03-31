import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, ChevronRight } from "lucide-react";
import NextLogo from "../components/NextLogo";
import WorksShowcaseSection from "../components/WorksShowcaseSection";
import { WORKS } from "../data/worksData";

const fadeUp = {
  hidden: { opacity: 0, y: 36 },
  show: { opacity: 1, y: 0 },
};

const solutions = [
  { icon: "🎬", title: "Produção de Conteúdo", desc: "Vídeos, reels, artes e legendas otimizadas para engajar e converter." },
  { icon: "📈", title: "Gestão de Tráfego", desc: "Campanhas no Meta e Google para atrair os clientes certos." },
  { icon: "🎯", title: "Posicionamento de Marca", desc: "Identidade, mensagem e presença digital alinhadas ao seu objetivo." },
  { icon: "📊", title: "Relatórios e Estratégia", desc: "Análises claras e plano de ação para crescimento contínuo." },
];

const clients = [
  { name: "RX Sports", sector: "Fitness" },
  { name: "Hunt Prime", sector: "E-commerce" },
  { name: "Day Delight", sector: "Gastronomia" },
  { name: "Grill Master", sector: "Restaurante" },
  { name: "Clínica Prime", sector: "Saúde" },
  { name: "Kamaleões", sector: "Criatividade" },
];

const proofs = [
  { metric: "+230%", label: "crescimento médio em alcance" },
  { metric: "6.2x", label: "ROAS médio nas campanhas" },
  { metric: "+50", label: "marcas atendidas" },
  { metric: "100%", label: "foco em resultado real" },
];

export default function Home() {
  return (
    <div className="bg-black text-white overflow-hidden">

      {/* ── HERO ─────────────────────────────────────────────────── */}
      <section className="relative min-h-screen flex flex-col items-center justify-center px-4 py-32">
        {/* Ambient blobs */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[800px] h-[500px] bg-next-pink/10 rounded-full blur-[120px]" />
          <div className="absolute bottom-1/3 right-1/4 w-[400px] h-[400px] bg-next-cyan/7 rounded-full blur-[100px]" />
          <div className="absolute top-1/2 left-1/4 w-[300px] h-[300px] bg-next-purple/7 rounded-full blur-[80px]" />
          {/* Subtle grid */}
          <div
            className="absolute inset-0 opacity-[0.025]"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,1) 1px, transparent 1px)",
              backgroundSize: "70px 70px",
            }}
          />
        </div>

        <motion.div
          variants={{ show: { transition: { staggerChildren: 0.11 } } }}
          initial="hidden"
          animate="show"
          className="relative text-center max-w-5xl mx-auto flex flex-col items-center gap-6"
        >
          <motion.div variants={fadeUp} className="mb-1">
            <NextLogo size="xl" />
          </motion.div>

          <motion.div
            variants={fadeUp}
            className="inline-flex items-center gap-2 bg-white/[0.05] border border-white/10 rounded-full px-5 py-2 text-[10px] text-white/50 tracking-[0.22em] uppercase font-semibold"
          >
            <span className="w-1.5 h-1.5 bg-next-pink rounded-full animate-pulse" />
            Estratégia · Tráfego · Conteúdo
          </motion.div>

          <motion.h1
            variants={fadeUp}
            className="text-4xl sm:text-6xl lg:text-8xl font-black leading-[0.95] tracking-tight"
          >
            Crescimento não depende<br />
            <span className="bg-gradient-to-r from-next-pink via-next-purple to-next-cyan bg-clip-text text-transparent">
              só de divulgar.
            </span>
          </motion.h1>

          <motion.p
            variants={fadeUp}
            className="text-base sm:text-xl text-white/45 max-w-2xl leading-relaxed"
          >
            A NEXT une tráfego, posicionamento e comunicação para transformar
            sua presença digital em resultado real e mensurável.
          </motion.p>

          <motion.div variants={fadeUp} className="flex flex-col sm:flex-row gap-4 mt-2">
            <Link
              to="/quiz"
              className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-9 py-4 rounded-full text-base transition-all hover:scale-105 shadow-2xl shadow-next-pink/25"
            >
              Quero saber mais <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="https://wa.me/5598991733625"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-white/[0.06] hover:bg-white/10 text-white font-semibold px-9 py-4 rounded-full text-base transition-all border border-white/10 hover:border-white/20"
            >
              Falar no WhatsApp
            </a>
          </motion.div>
        </motion.div>

        <div className="absolute bottom-10 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 text-white/15">
          <div className="w-px h-10 bg-gradient-to-b from-transparent to-white/20" />
          <span className="text-[9px] tracking-[0.3em] uppercase">Role</span>
        </div>
      </section>

      {/* ── PROVA SOCIAL ─────────────────────────────────────────── */}
      <section className="py-14 px-4 border-t border-white/[0.06]">
        <div className="max-w-4xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-6 md:gap-10">
          {proofs.map((p, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.08 }}
              className="text-center"
            >
              <div className="text-3xl sm:text-4xl font-black bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">
                {p.metric}
              </div>
              <div className="text-white/35 text-xs mt-2 leading-snug">{p.label}</div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* ── O QUE FAZEMOS ────────────────────────────────────────── */}
      <section className="py-24 px-4 border-t border-white/[0.06]">
        <div className="max-w-6xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mb-14"
          >
            <p className="text-next-pink text-[10px] font-bold tracking-[0.28em] uppercase mb-4">O que fazemos</p>
            <h2 className="text-3xl sm:text-5xl font-black max-w-2xl leading-tight">
              Estratégia completa para marcas que querem crescer de verdade.
            </h2>
          </motion.div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {solutions.map((s, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="bg-white/[0.03] border border-white/[0.07] rounded-2xl p-6 hover:border-next-pink/30 hover:bg-white/[0.05] transition-all group"
              >
                <div className="text-3xl mb-4">{s.icon}</div>
                <h3 className="text-base font-bold mb-2 group-hover:text-next-pink transition-colors">{s.title}</h3>
                <p className="text-white/40 text-sm leading-relaxed">{s.desc}</p>
              </motion.div>
            ))}
          </div>

          <div className="mt-8 text-center">
            <Link to="/produtos" className="inline-flex items-center gap-1.5 text-next-cyan hover:text-white text-sm font-medium transition-colors">
              Ver todos os produtos <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* ── CLIENTES ─────────────────────────────────────────────── */}
      <section className="py-20 px-4 border-t border-white/[0.06]">
        <div className="max-w-6xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mb-10 text-center"
          >
            <p className="text-white/25 text-[10px] font-bold tracking-[0.28em] uppercase mb-3">Clientes que confiam</p>
            <h2 className="text-2xl sm:text-3xl font-black">Marcas que escolheram crescer com estratégia.</h2>
          </motion.div>

          <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
            {clients.map((c, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, scale: 0.88 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.06 }}
                className="bg-white/[0.03] border border-white/[0.07] rounded-xl p-4 text-center hover:border-white/15 transition-all"
              >
                <div className="text-xl font-black text-white/60 mb-1">{c.name.charAt(0)}</div>
                <div className="text-[10px] font-bold text-white/60 leading-tight">{c.name}</div>
                <div className="text-[9px] text-white/25 mt-1">{c.sector}</div>
              </motion.div>
            ))}
          </div>

          <div className="mt-7 text-center">
            <Link to="/clientes" className="inline-flex items-center gap-1.5 text-next-cyan hover:text-white text-sm transition-colors">
              Ver todos os clientes <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* ── TRABALHOS ────────────────────────────────────────────── */}
      <section className="py-24 border-t border-white/[0.06]">
        <div className="max-w-6xl mx-auto px-4 mb-12">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
          >
            <p className="text-next-pink text-[10px] font-bold tracking-[0.28em] uppercase mb-4 flex items-center gap-3">
              <span className="w-6 h-px bg-next-pink" />
              Cases
            </p>
            <h2 className="text-3xl sm:text-5xl font-black mb-2">Trabalhos que falam por si.</h2>
            <p className="text-white/30 text-sm">Navegue pelos cases. Clique para ver a história completa.</p>
          </motion.div>
        </div>

        <WorksShowcaseSection works={WORKS.slice(0, 4)} showDetail={false} />

        <div className="text-center mt-12">
          <Link
            to="/trabalhos"
            className="inline-flex items-center gap-2 text-next-cyan hover:text-white text-sm font-medium transition-colors"
          >
            Ver todos os trabalhos <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* ── CTA QUIZ ─────────────────────────────────────────────── */}
      <section className="py-32 px-4 relative overflow-hidden border-t border-white/[0.06]">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute inset-0 bg-gradient-to-br from-next-pink/10 via-transparent to-next-cyan/6" />
        </div>
        <div className="max-w-3xl mx-auto text-center relative">
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
          >
            <p className="text-next-pink text-[10px] font-bold tracking-[0.28em] uppercase mb-6">Vamos começar?</p>
            <h2 className="text-4xl sm:text-6xl font-black mb-6 leading-tight">
              Sua marca está pronta para{" "}
              <span className="text-next-pink">crescer.</span>
            </h2>
            <p className="text-white/50 text-lg mb-10">
              Responda algumas perguntas e descubra o melhor caminho para sua empresa com a NEXT.
            </p>
            <Link
              to="/quiz"
              className="inline-flex items-center gap-3 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-10 py-5 rounded-full text-lg transition-all hover:scale-105 shadow-2xl shadow-next-pink/25"
            >
              Quero saber mais
              <ArrowRight className="w-5 h-5" />
            </Link>
          </motion.div>
        </div>
      </section>
    </div>
  );
}