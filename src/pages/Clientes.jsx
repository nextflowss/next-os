import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

const clients = [
  { name: "DS CELL", sector: "Telefonia & Tecnologia", desc: "Comunicação digital e tráfego para captação de clientes." },
  { name: "TOP FIT ACADEMIA", sector: "Fitness & Saúde", desc: "Posicionamento de marca e conteúdo estratégico." },
  { name: "CLÍNICA PRIME", sector: "Saúde & Estética", desc: "Presença digital e campanhas de conversão." },
  { name: "MODO CERTO", sector: "Educação", desc: "Estratégia de conteúdo e tráfego para captação." },
  { name: "SABOR REAL", sector: "Gastronomia", desc: "Identidade visual e gestão de redes sociais." },
  { name: "CONSTRUREX", sector: "Construção Civil", desc: "Marketing digital e geração de leads qualificados." },
  { name: "BELLA FORMA", sector: "Beleza & Estética", desc: "Conteúdo estratégico e presença no Instagram." },
  { name: "TECH MARANHÃO", sector: "Tecnologia", desc: "Branding digital e gestão de tráfego." },
];

export default function Clientes() {
  return (
    <div className="bg-black text-white min-h-screen">
      <section className="py-32 px-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-next-cyan/8 to-transparent pointer-events-none" />
        <div className="max-w-7xl mx-auto relative">
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }} className="text-center mb-20">
            <p className="text-next-cyan text-xs font-bold tracking-widest uppercase mb-4">Nossa carteira</p>
            <h1 className="text-6xl sm:text-8xl font-black tracking-tight mb-6">CLIENTES</h1>
            <p className="text-white/50 text-xl max-w-xl mx-auto">
              Marcas que escolheram crescer com estratégia, não apenas com sorte.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {clients.map((c, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08 }}
                className="group bg-white/[0.03] border border-white/8 rounded-2xl p-8 hover:border-next-pink/30 hover:bg-white/[0.05] transition-all cursor-default"
              >
                <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-next-pink/20 to-next-cyan/10 border border-white/10 flex items-center justify-center mb-5">
                  <span className="text-2xl font-black text-white">{c.name.charAt(0)}</span>
                </div>
                <h3 className="text-lg font-bold mb-1 group-hover:text-next-pink transition-colors">{c.name}</h3>
                <p className="text-next-cyan text-xs font-semibold uppercase tracking-widest mb-3">{c.sector}</p>
                <p className="text-white/40 text-sm leading-relaxed">{c.desc}</p>
              </motion.div>
            ))}
          </div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mt-20 text-center"
          >
            <p className="text-white/30 text-sm mb-6">Quer fazer parte desse time?</p>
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