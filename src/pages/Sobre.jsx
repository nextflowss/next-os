import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

const values = [
  { title: "Estratégia antes de tudo", desc: "Não fazemos post por fazer. Cada ação tem propósito, métrica e resultado esperado." },
  { title: "Comunicação alinhada", desc: "Sua mensagem precisa chegar do jeito certo, para a pessoa certa, na hora certa." },
  { title: "Crescimento sustentável", desc: "Construímos presença digital que dura, não apenas campanhas que acendem e apagam." },
  { title: "Parceria real", desc: "Trabalhamos junto com você. Somos parte do seu time, não um fornecedor distante." },
];

export default function Sobre() {
  return (
    <div className="bg-black text-white min-h-screen">
      {/* Hero */}
      <section className="py-32 px-4 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-next-pink/10 to-transparent pointer-events-none" />
        <div className="max-w-5xl mx-auto relative">
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
            <p className="text-next-pink text-xs font-bold tracking-widest uppercase mb-6">Sobre a Next</p>
            <h1 className="text-5xl sm:text-7xl font-black leading-tight mb-8">
              Nascemos para<br />
              <span className="bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">
                fazer diferente.
              </span>
            </h1>
            <p className="text-xl text-white/60 max-w-2xl leading-relaxed">
              A Next é uma agência de estratégia digital que acredita que crescimento de verdade exige mais do que presença online — exige posicionamento, consistência e inteligência.
            </p>
          </motion.div>
        </div>
      </section>

      {/* História */}
      <section className="py-20 px-4 border-t border-white/5">
        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-16 items-center">
          <motion.div initial={{ opacity: 0, x: -40 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}>
            <h2 className="text-3xl sm:text-4xl font-black mb-6">Nossa história</h2>
            <div className="space-y-4 text-white/60 leading-relaxed">
              <p>A Next surgiu da percepção de que a maioria das empresas investe em marketing sem estratégia. Criam conteúdo, impulsionam posts, mas não veem resultado real no faturamento.</p> de que a maioria das empresas investe em marketing sem estratégia. Criam conteúdo, impulsionam posts, mas não veem resultado real no faturamento.</p>
              <p>Fundamos a agência com uma missão clara: conectar estratégia de negócio com execução de marketing digital. Não somos apenas produtores de conteúdo — somos parceiros de crescimento.</p>
              <p>Nossa abordagem une tráfego pago, produção de conteúdo, posicionamento de marca e análise de dados para criar ecossistemas digitais que vendem e crescem.</p>
            </div>
          </motion.div>
          <motion.div initial={{ opacity: 0, x: 40 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} className="grid grid-cols-2 gap-4">
            {[
              { n: "3+", l: "anos de mercado" },
              { n: "50+", l: "clientes atendidos" },
              { n: "200+", l: "projetos entregues" },
              { n: "100%", l: "foco em resultado" },
            ].map((item, i) => (
              <div key={i} className="bg-white/[0.04] border border-white/8 rounded-2xl p-6 text-center">
                <div className="text-3xl font-black bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">{item.n}</div>
                <div className="text-white/40 text-sm mt-1">{item.l}</div>
              </div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* Valores */}
      <section className="py-20 px-4 bg-white/[0.02]">
        <div className="max-w-5xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mb-12">
            <p className="text-next-cyan text-xs font-bold tracking-widest uppercase mb-4">Como pensamos</p>
            <h2 className="text-3xl sm:text-4xl font-black">Nossos pilares</h2>
          </motion.div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {values.map((v, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className="bg-white/[0.03] border border-white/8 rounded-2xl p-8 hover:border-next-pink/30 transition-all"
              >
                <div className="w-8 h-1 bg-next-pink rounded-full mb-4" />
                <h3 className="text-xl font-bold mb-2">{v.title}</h3>
                <p className="text-white/50 leading-relaxed">{v.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-24 px-4 text-center">
        <motion.div initial={{ opacity: 0, scale: 0.9 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }}>
          <h2 className="text-3xl sm:text-5xl font-black mb-6">Pronto para o próximo nível?</h2>
          <Link to="/quiz" className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-8 py-4 rounded-full transition-all hover:scale-105 shadow-lg shadow-next-pink/30">
            Quero saber mais <ArrowRight className="w-4 h-4" />
          </Link>
        </motion.div>
      </section>
    </div>
  );
}