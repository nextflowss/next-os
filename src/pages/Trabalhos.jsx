import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { X, ArrowRight, ArrowUpRight } from "lucide-react";

const works = [
  {
    id: 1,
    client: "DS CELL",
    category: "Redes Sociais + Tráfego Pago",
    tags: ["Instagram", "Meta Ads", "Conteúdo"],
    color: "from-next-pink/30 to-next-purple/20",
    accent: "next-pink",
    challenge: "A DS CELL precisava aumentar o fluxo de clientes na loja física e digital, com uma comunicação mais profissional e campanhas que realmente trouxessem retorno.",
    solution: "Criamos um plano de conteúdo mensal com identidade visual forte, produção de reels e artes, e campanhas de tráfego pago segmentadas para a região com foco em conversão.",
    services: ["Gestão de Instagram", "Tráfego Meta Ads", "Produção de Reels", "Artes de Feed"],
    results: "Aumento de 40% no fluxo de atendimentos em 2 meses. Alcance orgânico triplicado nas primeiras semanas.",
  },
  {
    id: 2,
    client: "TOP FIT ACADEMIA",
    category: "Conteúdo + Posicionamento",
    tags: ["Instagram", "Reels", "Stories"],
    color: "from-next-cyan/30 to-next-pink/10",
    accent: "next-cyan",
    challenge: "A academia precisava se destacar em um mercado saturado, com uma comunicação que transmitisse autoridade, motivação e resultado.",
    solution: "Desenvolvemos uma estratégia de conteúdo focada em transformação, depoimentos e bastidores da academia, com produção semanal de vídeos e gestão total do Instagram.",
    services: ["Produção de Conteúdo", "Gestão de Redes", "Identidade Editorial", "Stories Estratégicos"],
    results: "Crescimento de 200% no engajamento. Novos alunos citando o Instagram como canal de descoberta.",
  },
];

function WorkModal({ work, onClose }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-sm flex items-start justify-center overflow-y-auto py-8 px-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 60, opacity: 0 }}
        transition={{ type: "spring", damping: 25 }}
        className="bg-[#0a0a0a] border border-white/10 rounded-3xl max-w-3xl w-full p-8 relative"
        onClick={e => e.stopPropagation()}
      >
        <button onClick={onClose} className="absolute top-6 right-6 text-white/40 hover:text-white transition-colors">
          <X className="w-6 h-6" />
        </button>

        <div className={`h-48 rounded-2xl bg-gradient-to-br ${work.color} mb-8 flex items-end p-6`}>
          <div>
            <p className="text-white/50 text-xs uppercase tracking-widest mb-1">{work.category}</p>
            <h2 className="text-3xl font-black text-white">{work.client}</h2>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-8">
          {work.tags.map(t => (
            <span key={t} className="bg-white/8 border border-white/10 text-white/60 text-xs px-3 py-1 rounded-full">{t}</span>
          ))}
        </div>

        <div className="space-y-6">
          <div>
            <h3 className="text-next-pink text-xs font-bold uppercase tracking-widest mb-2">Desafio</h3>
            <p className="text-white/60 leading-relaxed">{work.challenge}</p>
          </div>
          <div>
            <h3 className="text-next-cyan text-xs font-bold uppercase tracking-widest mb-2">Solução</h3>
            <p className="text-white/60 leading-relaxed">{work.solution}</p>
          </div>
          <div>
            <h3 className="text-white/40 text-xs font-bold uppercase tracking-widest mb-2">Serviços</h3>
            <div className="flex flex-wrap gap-2">
              {work.services.map(s => (
                <span key={s} className="bg-next-pink/10 border border-next-pink/20 text-next-pink text-xs px-3 py-1 rounded-full">{s}</span>
              ))}
            </div>
          </div>
          <div>
            <h3 className="text-white/40 text-xs font-bold uppercase tracking-widest mb-2">Resultados</h3>
            <p className="text-white/80 font-medium leading-relaxed">{work.results}</p>
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-white/5">
          <Link
            to="/quiz"
            onClick={onClose}
            className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-6 py-3 rounded-full text-sm transition-all"
          >
            Quero resultados assim <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default function Trabalhos() {
  const [selected, setSelected] = useState(null);

  return (
    <div className="bg-black text-white min-h-screen">
      <AnimatePresence>
        {selected && <WorkModal work={selected} onClose={() => setSelected(null)} />}
      </AnimatePresence>

      <section className="py-32 px-4">
        <div className="max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} className="mb-20">
            <p className="text-next-pink text-xs font-bold tracking-widest uppercase mb-4">Portfólio</p>
            <h1 className="text-5xl sm:text-7xl font-black leading-tight">
              Trabalhos que<br />
              <span className="bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">geram resultado.</span>
            </h1>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {works.map((w, i) => (
              <motion.div
                key={w.id}
                initial={{ opacity: 0, y: 40 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.15 }}
                onClick={() => setSelected(w)}
                className="group cursor-pointer"
              >
                <div className={`relative h-72 sm:h-80 rounded-3xl bg-gradient-to-br ${w.color} border border-white/8 overflow-hidden flex flex-col justify-end p-8 hover:border-white/20 transition-all`}>
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                  <div className="absolute top-6 right-6 opacity-0 group-hover:opacity-100 transition-all bg-white/10 backdrop-blur-sm p-2 rounded-full">
                    <ArrowUpRight className="w-5 h-5 text-white" />
                  </div>
                  <div className="relative">
                    <div className="flex flex-wrap gap-2 mb-3">
                      {w.tags.map(t => (
                        <span key={t} className="bg-black/40 backdrop-blur-sm text-white/60 text-xs px-3 py-1 rounded-full border border-white/10">{t}</span>
                      ))}
                    </div>
                    <p className="text-white/40 text-xs uppercase tracking-widest mb-1">{w.category}</p>
                    <h3 className="text-2xl sm:text-3xl font-black text-white group-hover:text-next-pink transition-colors">{w.client}</h3>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>

          <motion.div initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} className="mt-16 text-center">
            <p className="text-white/30 mb-6">Quer ser o próximo case de sucesso?</p>
            <Link
              to="/quiz"
              className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-8 py-4 rounded-full transition-all hover:scale-105 shadow-lg shadow-next-pink/30"
            >
              Quero saber mais <ArrowRight className="w-4 h-4" />
            </Link>
          </motion.div>
        </div>
      </section>
    </div>
  );
}