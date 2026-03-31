import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, ChevronRight } from "lucide-react";
import NextLogo from "../components/NextLogo";
import WorksMotionGrid from "../components/WorksMotionGrid";

const fadeUp = { hidden: { opacity: 0, y: 40 }, show: { opacity: 1, y: 0 } };

const worksHome = [
  {
    id: 1, client: "DS CELL", category: "Redes Sociais + Tráfego",
    tags: ["Instagram", "Meta Ads"],
    color: "from-next-pink/30 to-next-purple/20",
    challenge: "Aumentar fluxo de clientes e profissionalizar a comunicação digital.",
    solution: "Plano de conteúdo mensal + campanhas de tráfego pago segmentadas.",
    services: ["Gestão de Instagram", "Tráfego Meta Ads", "Reels"],
    results: "Aumento de 40% no fluxo de atendimentos em 2 meses.",
  },
  {
    id: 2, client: "TOP FIT ACADEMIA", category: "Conteúdo + Posicionamento",
    tags: ["Instagram", "Reels"],
    color: "from-next-cyan/30 to-next-pink/10",
    challenge: "Destacar a academia em mercado saturado com comunicação de autoridade.",
    solution: "Estratégia de conteúdo com vídeos semanais e gestão completa.",
    services: ["Produção de Conteúdo", "Gestão de Redes"],
    results: "Crescimento de 200% no engajamento.",
  },
  {
    id: 3, client: "CLÍNICA PRIME", category: "Marketing + Captação",
    tags: ["Google Ads", "Conversão"],
    color: "from-next-purple/30 to-next-cyan/10",
    challenge: "Aumentar captação de pacientes para procedimentos de alto ticket.",
    solution: "Google Ads + funil com landing pages específicas por procedimento.",
    services: ["Google Ads", "Meta Ads", "Landing Pages"],
    results: "3x mais leads em 60 dias. Custo por lead reduzido 55%.",
  },
  {
    id: 4, client: "CONSTRUREX", category: "Leads + Tráfego",
    tags: ["Google Ads", "Leads"],
    color: "from-next-cyan/25 to-next-purple/15",
    challenge: "Gerar leads qualificados para construção civil em região competitiva.",
    solution: "Campanhas segmentadas por intenção de compra e páginas de captura.",
    services: ["Google Ads", "Meta Ads", "CRM"],
    results: "83 leads no primeiro mês. 12 orçamentos fechados.",
  },
];

const solutions = [
  { icon: "🎬", title: "Produção de Conteúdo", desc: "Vídeos, reels, artes e legendas otimizadas para engajar e converter." },
  { icon: "📈", title: "Gestão de Tráfego", desc: "Campanhas estratégicas no Meta e Google para atrair os clientes certos." },
  { icon: "🎯", title: "Posicionamento de Marca", desc: "Identidade, mensagem e presença digital alinhadas ao seu objetivo." },
  { icon: "📊", title: "Relatórios e Estratégia", desc: "Análises claras e plano de ação para crescimento contínuo." },
];

const clients = [
  { name: "DS CELL", sector: "Telefonia" },
  { name: "TOP FIT ACADEMIA", sector: "Fitness" },
  { name: "CLÍNICA PRIME", sector: "Saúde" },
  { name: "MODO CERTO", sector: "Educação" },
  { name: "SABOR REAL", sector: "Gastronomia" },
  { name: "CONSTRUREX", sector: "Construção" },
];

const proofs = [
  { metric: "+120%", label: "crescimento médio em alcance" },
  { metric: "3x", label: "mais conversões com funil ativo" },
  { metric: "+50", label: "clientes atendidos" },
  { metric: "100%", label: "foco em resultado real" },
];

export default function Home() {
  return (
    <div className="bg-black text-white">
      {/* HERO */}
      <section className="relative min-h-screen flex flex-col items-center justify-center px-4 py-32 overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[900px] h-[500px] bg-next-pink/8 rounded-full blur-3xl" />
          <div className="absolute bottom-1/3 right-1/4 w-[500px] h-[400px] bg-next-cyan/6 rounded-full blur-3xl" />
          <div className="absolute top-1/2 left-1/4 w-[300px] h-[300px] bg-next-purple/6 rounded-full blur-3xl" />
          {/* Subtle grid lines */}
          <div className="absolute inset-0" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,0.015) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.015) 1px, transparent 1px)', backgroundSize: '60px 60px' }} />
        </div>

        <motion.div
          variants={{ show: { transition: { staggerChildren: 0.12 } } }}
          initial="hidden"
          animate="show"
          className="relative text-center max-w-5xl mx-auto flex flex-col items-center gap-6"
        >
          <motion.div variants={fadeUp} className="mb-2">
            <NextLogo size="xl" />
          </motion.div>

          <motion.div variants={fadeUp} className="inline-flex items-center gap-2 bg-white/5 border border-white/10 rounded-full px-5 py-2 text-xs text-white/50 tracking-widest uppercase font-medium">
            <span className="w-1.5 h-1.5 bg-next-pink rounded-full animate-pulse" />
            Estratégia · Tráfego · Conteúdo
          </motion.div>

          <motion.h1 variants={fadeUp} className="text-4xl sm:text-6xl lg:text-8xl font-black leading-none tracking-tight">
            Crescimento não depende<br />
            <span className="bg-gradient-to-r from-next-pink via-next-purple to-next-cyan bg-clip-text text-transparent">
              só de divulgar.
            </span>
          </motion.h1>

          <motion.p variants={fadeUp} className="text-lg sm:text-xl text-white/50 max-w-2xl leading-relaxed">
            Depende de estratégia para atrair, engajar e vender. A NEXT une tráfego, posicionamento e comunicação para transformar sua presença digital em resultado real.
          </motion.p>

          <motion.div variants={fadeUp} className="flex flex-col sm:flex-row gap-4 mt-2">
            <Link
              to="/quiz"
              className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-8 py-4 rounded-full text-base transition-all hover:scale-105 shadow-xl shadow-next-pink/25"
            >
              Quero saber mais
              <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="https://wa.me/5598991733625"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-white/8 hover:bg-white/15 text-white font-semibold px-8 py-4 rounded-full text-base transition-all border border-white/10"
            >
              Falar no WhatsApp
            </a>
          </motion.div>
        </motion.div>

        <div className="absolute bottom-10 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 animate-bounce text-white/20">
          <div className="w-[1px] h-10 bg-gradient-to-b from-transparent to-white/20" />
          <span className="text-[10px] tracking-widest uppercase">Role</span>
        </div>
      </section>

      {/* O QUE A NEXT FAZ */}
      <section className="py-24 px-4 border-t border-white/5">
        <div className="max-w-7xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mb-16"
          >
            <p className="text-next-pink text-xs font-bold tracking-widest uppercase mb-4">O que fazemos</p>
            <h2 className="text-3xl sm:text-5xl font-black max-w-2xl">
              Estratégia completa para marcas que querem crescer de verdade.
            </h2>
          </motion.div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {solutions.map((s, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 40 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="bg-white/[0.03] border border-white/8 rounded-2xl p-6 hover:border-next-pink/40 transition-all group"
              >
                <div className="text-4xl mb-4">{s.icon}</div>
                <h3 className="text-lg font-bold mb-2 group-hover:text-next-pink transition-colors">{s.title}</h3>
                <p className="text-white/50 text-sm leading-relaxed">{s.desc}</p>
              </motion.div>
            ))}
          </div>
          <div className="mt-10 text-center">
            <Link to="/produtos" className="inline-flex items-center gap-2 text-next-cyan hover:text-white text-sm font-medium transition-colors">
              Ver todos os produtos <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* PROVA SOCIAL */}
      <section className="py-20 px-4 bg-white/[0.02]">
        <div className="max-w-7xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-8">
          {proofs.map((p, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0 }}
              whileInView={{ opacity: 1 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.1 }}
              className="text-center"
            >
              <div className="text-4xl sm:text-5xl font-black bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">{p.metric}</div>
              <div className="text-white/50 text-sm mt-2">{p.label}</div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* CLIENTES */}
      <section className="py-24 px-4 border-t border-white/5">
        <div className="max-w-7xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mb-12 text-center"
          >
            <p className="text-white/30 text-xs font-bold tracking-widest uppercase mb-4">Clientes que confiam</p>
            <h2 className="text-3xl sm:text-4xl font-black">Marcas que escolheram crescer com estratégia.</h2>
          </motion.div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {clients.map((c, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, scale: 0.9 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.07 }}
                className="bg-white/[0.03] border border-white/8 rounded-xl p-4 text-center hover:border-white/20 transition-all"
              >
                <div className="text-2xl font-black text-white/80 mb-1">{c.name.charAt(0)}</div>
                <div className="text-xs font-bold text-white/80">{c.name}</div>
                <div className="text-[10px] text-white/30 mt-1">{c.sector}</div>
              </motion.div>
            ))}
          </div>
          <div className="mt-8 text-center">
            <Link to="/clientes" className="inline-flex items-center gap-2 text-next-cyan hover:text-white text-sm transition-colors">
              Ver todos os clientes <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* TRABALHOS DESTAQUE */}
      <section className="border-t border-white/5 overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 pt-24">
          <motion.div initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mb-4">
            <p className="text-next-pink text-xs font-bold tracking-widest uppercase mb-4 flex items-center gap-2">
              <span className="w-5 h-[1px] bg-next-pink inline-block" />
              Cases
            </p>
            <h2 className="text-3xl sm:text-5xl font-black mb-3">Trabalhos que falam por si.</h2>
            <p className="text-white/30 text-sm">Role para explorar · Clique para ver o case</p>
          </motion.div>
        </div>
        <WorksMotionGrid works={worksHome} compact={true} />
        <div className="text-center pb-16">
          <Link to="/trabalhos" className="inline-flex items-center gap-2 text-next-cyan hover:text-white text-sm font-medium transition-colors">
            Ver todos os trabalhos <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* CTA QUIZ */}
      <section className="py-32 px-4 relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute inset-0 bg-gradient-to-br from-next-pink/15 via-transparent to-next-cyan/10" />
        </div>
        <div className="max-w-3xl mx-auto text-center relative">
          <motion.div initial={{ opacity: 0, scale: 0.9 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }}>
            <p className="text-next-pink text-xs font-bold tracking-widest uppercase mb-6">Vamos começar?</p>
            <h2 className="text-4xl sm:text-6xl font-black mb-6 leading-tight">
              Sua marca está pronta para <span className="text-next-pink">crescer.</span>
            </h2>
            <p className="text-white/60 text-lg mb-10">
              Responda algumas perguntas e descubra o melhor caminho para sua empresa com a NEXT.
            </p>
            <Link
              to="/quiz"
              className="inline-flex items-center gap-3 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-10 py-5 rounded-full text-lg transition-all hover:scale-105 shadow-xl shadow-next-pink/30"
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