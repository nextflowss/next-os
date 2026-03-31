import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import WorksMotionGrid from "../components/WorksMotionGrid";

const works = [
  {
    id: 1,
    client: "DS CELL",
    category: "Redes Sociais + Tráfego Pago",
    tags: ["Instagram", "Meta Ads", "Reels"],
    color: "from-next-pink/30 to-next-purple/20",
    challenge: "A DS CELL precisava aumentar o fluxo de clientes na loja física e digital, com comunicação mais profissional e campanhas que realmente trouxessem retorno.",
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
    challenge: "A academia precisava se destacar em mercado saturado, com comunicação que transmitisse autoridade, motivação e resultado.",
    solution: "Desenvolvemos estratégia de conteúdo focada em transformação, depoimentos e bastidores da academia, com produção semanal de vídeos e gestão total do Instagram.",
    services: ["Produção de Conteúdo", "Gestão de Redes", "Identidade Editorial", "Stories Estratégicos"],
    results: "Crescimento de 200% no engajamento. Novos alunos citando o Instagram como canal de descoberta.",
  },
  {
    id: 3,
    client: "CLÍNICA PRIME",
    category: "Marketing Digital + Captação",
    tags: ["Google Ads", "Instagram", "Conversão"],
    color: "from-next-purple/30 to-next-cyan/10",
    challenge: "Aumentar captação de pacientes para procedimentos estéticos de alto ticket com comunicação premium.",
    solution: "Estratégia integrada com Google Ads, Instagram premium e funil de conversão com landing pages específicas por procedimento.",
    services: ["Google Ads", "Meta Ads", "Conteúdo Premium", "Landing Pages"],
    results: "3x mais leads qualificados em 60 dias. Custo por lead reduzido em 55%.",
  },
  {
    id: 4,
    client: "MODO CERTO",
    category: "Estratégia + Conteúdo Educacional",
    tags: ["YouTube", "Instagram", "Tráfego"],
    color: "from-next-pink/20 to-next-cyan/20",
    challenge: "Posicionar a marca como referência educacional e aumentar as matrículas no curso online.",
    solution: "Criação de conteúdo de autoridade, funil de vendas estruturado e campanhas de performance com remarketing avançado.",
    services: ["Estratégia de Conteúdo", "Gestão de Tráfego", "Funil de Vendas", "Remarketing"],
    results: "+180% em matrículas no primeiro trimestre. Taxa de conversão da landing page aumentou 3.2x.",
  },
  {
    id: 5,
    client: "SABOR REAL",
    category: "Branding + Redes Sociais",
    tags: ["Instagram", "Reels", "Stories"],
    color: "from-yellow-500/20 to-next-pink/15",
    challenge: "Criar uma identidade visual e comunicação que destacasse o restaurante em mercado local competitivo.",
    solution: "Redesign da comunicação visual, produção gastronômica de conteúdo e campanhas segmentadas para delivery e público local.",
    services: ["Identidade Editorial", "Produção de Conteúdo", "Meta Ads Local", "Stories Diários"],
    results: "Aumento de 85% no engajamento orgânico. +120 novos seguidores por semana em média.",
  },
  {
    id: 6,
    client: "CONSTRUREX",
    category: "Geração de Leads + Tráfego",
    tags: ["Google Ads", "Meta Ads", "Leads"],
    color: "from-next-cyan/25 to-next-purple/15",
    challenge: "Gerar leads qualificados para serviços de construção civil em uma região com alta concorrência.",
    solution: "Campanhas de geração de leads no Google e Meta, com anúncios segmentados por intenção de compra e páginas de captura otimizadas.",
    services: ["Google Ads", "Meta Ads", "Landing Page", "CRM"],
    results: "83 leads qualificados no primeiro mês. 12 orçamentos fechados em 30 dias.",
  },
];

export default function Trabalhos() {
  return (
    <div className="bg-black text-white min-h-screen overflow-hidden">
      {/* Header */}
      <section className="pt-28 pb-12 px-6 sm:px-10">
        <div className="max-w-4xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          >
            <p className="text-next-pink text-xs font-bold tracking-widest uppercase mb-5 flex items-center gap-2">
              <span className="w-5 h-[1px] bg-next-pink inline-block" />
              Portfólio
            </p>
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-black leading-none tracking-tight mb-6">
              Trabalhos que<br />
              <span className="bg-gradient-to-r from-next-pink via-next-purple to-next-cyan bg-clip-text text-transparent">
                geram resultado.
              </span>
            </h1>
            <p className="text-white/40 text-lg max-w-xl leading-relaxed">
              Role para explorar os cases. Clique em qualquer card para ver a história completa.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Instruction hint */}
      <div className="flex justify-center mb-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.8 }}
          className="flex items-center gap-2 text-white/20 text-xs"
        >
          <span>↓</span>
          <span>Role para explorar</span>
          <span>↓</span>
        </motion.div>
      </div>

      {/* Motion grid — scroll-driven */}
      <WorksMotionGrid works={works} compact={false} />

      {/* CTA */}
      <section className="py-28 px-6 text-center relative">
        <div className="absolute inset-0 bg-gradient-to-t from-next-pink/8 via-transparent to-transparent pointer-events-none" />
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="relative max-w-xl mx-auto"
        >
          <p className="text-white/30 text-sm mb-3">Quer ser o próximo case de sucesso?</p>
          <h2 className="text-3xl sm:text-4xl font-black mb-8">
            Sua marca merece resultados assim.
          </h2>
          <Link
            to="/quiz"
            className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-10 py-4 rounded-full transition-all hover:scale-105 shadow-xl shadow-next-pink/25"
          >
            Quero saber mais <ArrowRight className="w-4 h-4" />
          </Link>
        </motion.div>
      </section>
    </div>
  );
}