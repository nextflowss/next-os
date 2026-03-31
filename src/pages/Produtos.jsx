import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, Check, X, ChevronRight } from "lucide-react";

const CATALOG = {
  recorrencia: [
    {
      id: "essentials",
      nome: "Essentials",
      subtitulo: "Legado",
      preco: "R$ 1.497/mês",
      preco_visible: true,
      resumo: "Presença digital consistente para marcas que estão consolidando sua comunicação.",
      entrega: "2 Reels + 12 Artes + Histórias estratégicas",
      inclui: ["2 vídeos/reels por mês", "12 artes para feed e stories", "Planejamento editorial mensal", "Relatório mensal", "Gestão de comentários", "Check-in mensal por chamada"],
      nao_inclui: ["Tráfego pago incluído", "Cobertura externa de eventos", "Gravação presencial externa"],
      ajustes: "2 rodadas por peça",
      aprovacao: "48h úteis",
      minimo: "3 meses",
      destaque: false,
      cor: "from-white/5 to-white/[0.02]",
      acento: "text-white/60",
    },
    {
      id: "growth-core",
      nome: "Growth Core",
      subtitulo: "Presença",
      preco: "R$ 2.297/mês",
      preco_visible: true,
      resumo: "Presença digital ativa com produção de conteúdo e base de tráfego para gerar alcance real.",
      entrega: "4 Reels + 16 Artes + Tráfego básico incluso",
      inclui: ["4 vídeos/reels por mês", "16 artes para feed e stories", "Planejamento editorial mensal", "Gestão básica de tráfego pago", "Relatório mensal", "Check-in quinzenal"],
      nao_inclui: ["Gestão avançada de tráfego", "Cobertura externa de eventos", "Site ou landing page"],
      ajustes: "2 rodadas por peça",
      aprovacao: "48h úteis",
      minimo: "3 meses",
      destaque: false,
      cor: "from-next-cyan/8 to-white/[0.02]",
      acento: "text-next-cyan",
    },
    {
      id: "growth-scale",
      nome: "Growth Scale",
      subtitulo: "Leads",
      preco: "R$ 3.497/mês",
      preco_visible: true,
      resumo: "Estratégia completa de conteúdo + tráfego para empresas que querem crescer com consistência.",
      entrega: "6 Reels + 20 Artes + Gestão de Tráfego",
      inclui: ["6 vídeos/reels por mês", "20 artes para feed e stories", "Gestão completa Meta Ads + Google Ads", "Otimização de campanhas semanal", "Relatório quinzenal com análise", "Check-in semanal por chamada"],
      nao_inclui: ["Cobertura externa de eventos", "Desenvolvimento de site", "Automações com WhatsApp"],
      ajustes: "3 rodadas por peça",
      aprovacao: "36h úteis",
      minimo: "3 meses",
      destaque: true,
      cor: "from-next-pink/12 to-next-purple/5",
      acento: "text-next-pink",
    },
    {
      id: "growth-elite",
      nome: "Growth Elite",
      subtitulo: "Estratégia",
      preco: "R$ 5.497/mês",
      preco_visible: true,
      resumo: "A solução mais completa da Next: conteúdo, tráfego avançado e inteligência estratégica integrados.",
      entrega: "8 Reels + Artes ilimitadas + Tráfego avançado",
      inclui: ["8 vídeos/reels por mês", "Artes ilimitadas para feed e stories", "Gestão avançada Multi-plataforma", "Estratégia de funil completo", "Relatório semanal com insights", "Gerente de conta dedicado", "Acesso a relatórios em tempo real"],
      nao_inclui: ["Cobertura de grandes eventos externos", "Produção de site inclusa"],
      ajustes: "Ilimitado",
      aprovacao: "24h úteis",
      minimo: "3 meses",
      destaque: false,
      cor: "from-next-purple/12 to-next-pink/5",
      acento: "text-next-purple",
    },
  ],
  projetos: [
    {
      id: "setup-web-start",
      nome: "Setup Web Start",
      subtitulo: "Projetos",
      preco_visible: false,
      resumo: "Site institucional profissional com identidade visual alinhada e estrutura otimizada para conversão.",
      entrega: "Site responsivo + SEO básico + Integração WhatsApp",
      inclui: ["Site institucional responsivo", "Até 5 seções", "SEO básico on-page", "Botão WhatsApp integrado", "Formulário de contato", "Hospedagem guiada"],
      nao_inclui: ["Blog ou e-commerce", "Integração com CRM", "Gestão de conteúdo mensal"],
      ajustes: "2 rodadas de revisão",
      aprovacao: "Entrega em 15 dias úteis",
      garantia: "30 dias de suporte técnico",
      destaque: false,
      cor: "from-white/5 to-white/[0.02]",
      acento: "text-white/60",
    },
    {
      id: "setup-essentials",
      nome: "Setup Essentials",
      subtitulo: "Projetos",
      preco_visible: false,
      resumo: "Site profissional com integração de ferramentas e estrutura pronta para escalar.",
      entrega: "Site + CRM básico + Automação de leads",
      inclui: ["Site profissional responsivo", "Até 8 seções", "Integração com CRM simples", "Automação de e-mails de boas-vindas", "SEO on-page avançado", "Analytics configurado", "Treinamento de uso"],
      nao_inclui: ["E-commerce", "Automações complexas de WhatsApp", "Gestão de conteúdo mensal"],
      ajustes: "3 rodadas de revisão",
      aprovacao: "Entrega em 21 dias úteis",
      garantia: "60 dias de suporte técnico",
      destaque: true,
      cor: "from-next-cyan/8 to-white/[0.02]",
      acento: "text-next-cyan",
    },
    {
      id: "next-ai-engine",
      nome: "Next AI Engine",
      subtitulo: "Projetos",
      preco_visible: false,
      resumo: "Automação inteligente com IA e WhatsApp para qualificar leads e automatizar o atendimento.",
      entrega: "Bot WhatsApp + IA + Funil automatizado",
      inclui: ["Chatbot inteligente no WhatsApp", "Funil de qualificação automatizado", "Integração com CRM", "Relatório de conversas e qualificação", "Configuração de tags e segmentação", "Treinamento completo da equipe"],
      nao_inclui: ["Gestão de tráfego mensal", "Produção de conteúdo recorrente"],
      ajustes: "Incluídas por 30 dias",
      aprovacao: "Entrega em 25 dias úteis",
      garantia: "90 dias de suporte técnico",
      destaque: false,
      cor: "from-next-pink/10 to-next-purple/5",
      acento: "text-next-pink",
    },
    {
      id: "setup-business-flow",
      nome: "Setup Business Flow",
      subtitulo: "Projetos",
      preco_visible: false,
      resumo: "Sistema completo de gestão de leads, CRM e automações para empresas que querem escalar com processo.",
      entrega: "CRM + Automações + WhatsApp + Site",
      inclui: ["Site institucional completo", "CRM configurado e integrado", "Automações de WhatsApp", "Bot de qualificação de leads", "Dashboard de vendas", "Integração com plataformas de anúncios", "Treinamento completo da equipe"],
      nao_inclui: ["Gestão mensal de tráfego", "Produção de conteúdo recorrente"],
      ajustes: "Incluídas por 60 dias",
      aprovacao: "Entrega em 35 dias úteis",
      garantia: "120 dias de suporte técnico",
      destaque: false,
      cor: "from-next-purple/10 to-next-cyan/5",
      acento: "text-next-purple",
    },
  ],
  onedemand: [
    {
      id: "reels-premium",
      nome: "Reels Premium",
      subtitulo: "One-Demand",
      preco_visible: false,
      resumo: "Produção episódica de reels de alta qualidade para campanhas, lançamentos ou séries de conteúdo.",
      entrega: "Pacote de reels com edição cinematográfica",
      inclui: ["Captação com equipe especializada", "Edição com motion e efeitos", "Pacotes a partir de 3 reels", "Entrega em até 5 dias úteis", "Legendas e adaptação para stories", "Versão horizontal e vertical"],
      nao_inclui: ["Gestão mensal de redes sociais", "Tráfego pago incluso"],
      ajustes: "1 rodada de ajuste por peça",
      aprovacao: "Sob demanda — sem vínculo mensal",
      destaque: false,
      cor: "from-next-pink/10 to-white/[0.02]",
      acento: "text-next-pink",
    },
    {
      id: "visionary-360",
      nome: "Visionary 360",
      subtitulo: "One-Demand",
      preco_visible: false,
      resumo: "Cobertura audiovisual completa de eventos, lançamentos e experiências de marca.",
      entrega: "Vídeo de cobertura 360 + fotos + highlights",
      inclui: ["Equipe de filmagem no local", "Cobertura completa do evento", "Edição de vídeo principal (3-5min)", "Cortes para redes sociais", "Ensaio fotográfico complementar", "Entrega em até 7 dias úteis"],
      nao_inclui: ["Transmissão ao vivo", "Drone incluso (opcional)"],
      ajustes: "1 rodada de ajuste",
      aprovacao: "Sob demanda — agendamento prévio obrigatório",
      destaque: true,
      cor: "from-next-cyan/10 to-next-purple/5",
      acento: "text-next-cyan",
    },
    {
      id: "skyline-capture",
      nome: "Skyline Capture",
      subtitulo: "One-Demand",
      preco_visible: false,
      resumo: "Captação aérea 4K com drone DJI Mini 3 para imóveis, eventos, obras e campanhas de impacto.",
      entrega: "Vídeo aéreo 4K + fotos aéreas editadas",
      inclui: ["Voo completo com DJI Mini 3 Pro", "Gravação em 4K/60fps", "Edição cinematográfica do material", "Pacote de fotos aéreas em alta resolução", "Adaptação para stories e feed", "Entrega em até 5 dias úteis"],
      nao_inclui: ["Cobertura interna do imóvel", "Equipe de filmagem terrestre"],
      ajustes: "Edição inclusa — sem rodadas extras",
      aprovacao: "Sujeito a condições climáticas e autorização de voo",
      destaque: false,
      cor: "from-next-cyan/8 to-next-pink/5",
      acento: "text-next-cyan",
    },
  ],
};

const TABS = [
  { key: "recorrencia", label: "Assinatura", desc: "Gestão mensal" },
  { key: "projetos", label: "Projetos", desc: "Escopo fechado" },
  { key: "onedemand", label: "One-Demand", desc: "Sob demanda" },
];

function ProductCard({ product, onSelect, tab }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      className={`relative group cursor-pointer bg-gradient-to-br ${product.cor} border rounded-3xl p-7 transition-all hover:scale-[1.02] hover:shadow-2xl flex flex-col h-full ${
        product.destaque ? "border-next-pink/40 hover:border-next-pink/60" : "border-white/[0.08] hover:border-white/20"
      }`}
      onClick={() => onSelect(product)}
    >
      {product.destaque && (
        <div className="absolute top-5 right-5 bg-next-pink text-white text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full">
          Mais popular
        </div>
      )}

      <div className="mb-5">
        <p className={`text-[10px] font-bold uppercase tracking-[0.2em] mb-1 ${product.acento}`}>
          {product.subtitulo}
        </p>
        <h3 className="text-xl font-black mb-2 group-hover:text-next-pink transition-colors duration-300">
          {product.nome}
        </h3>
        {product.preco_visible ? (
          <p className="text-2xl font-black text-white">{product.preco}</p>
        ) : (
          <p className="text-white/40 text-sm font-medium">Atendimento especializado</p>
        )}
      </div>

      <p className="text-white/45 text-sm leading-relaxed flex-1">{product.resumo}</p>

      <div className="flex items-center justify-between mt-5">
        <span className="text-white/25 text-xs">{product.entrega?.split("+")[0]?.trim()}</span>
        <div className="w-8 h-8 rounded-full bg-white/[0.06] border border-white/[0.08] group-hover:bg-next-pink/15 group-hover:border-next-pink/30 flex items-center justify-center transition-all">
          <ChevronRight className="w-4 h-4 text-white/40 group-hover:text-next-pink transition-colors" />
        </div>
      </div>
    </motion.div>
  );
}

function ProductModal({ product, onClose }) {
  const isRecorrencia = product.subtitulo === "Legado" || ["Presença", "Leads", "Estratégia"].includes(product.subtitulo) || product.preco_visible;
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[200] flex items-end md:items-center justify-center p-0 md:p-6"
      style={{ backgroundColor: "rgba(0,0,0,0.85)", backdropFilter: "blur(16px)" }}
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 40, opacity: 0, scale: 0.97 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className="relative w-full md:max-w-2xl rounded-t-3xl md:rounded-3xl border border-white/[0.08] overflow-hidden flex flex-col"
        style={{ maxHeight: "92dvh", background: "#080808" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`relative flex-shrink-0 p-8 pb-6 bg-gradient-to-br ${product.cor}`}>
          <button
            onClick={onClose}
            className="absolute top-5 right-5 w-9 h-9 rounded-2xl bg-black/40 backdrop-blur-md border border-white/10 flex items-center justify-center text-white/50 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
          <p className={`text-[10px] font-bold uppercase tracking-[0.2em] mb-1 ${product.acento}`}>{product.subtitulo}</p>
          <h2 className="text-3xl font-black text-white mb-1">{product.nome}</h2>
          {product.preco_visible ? (
            <p className="text-2xl font-black text-white/90 mt-2">{product.preco}</p>
          ) : (
            <p className="text-white/40 text-sm mt-2">Atendimento consultivo · Diagnóstico gratuito</p>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-7 space-y-6" style={{ scrollbarWidth: "none" }}>
          <p className="text-white/55 text-sm leading-relaxed">{product.resumo}</p>

          {/* Entrega */}
          <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4">
            <p className="text-white/25 text-[10px] uppercase tracking-widest mb-2">Entrega padrão</p>
            <p className="text-white font-semibold text-sm">{product.entrega}</p>
          </div>

          {/* Inclui */}
          {product.inclui?.length > 0 && (
            <div>
              <p className="text-white/25 text-[10px] uppercase tracking-widest mb-3">Inclui</p>
              <div className="space-y-2">
                {product.inclui.map((item, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <Check className="w-4 h-4 text-next-cyan flex-shrink-0 mt-0.5" />
                    <span className="text-white/60 text-sm">{item}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Não inclui */}
          {product.nao_inclui?.length > 0 && (
            <div>
              <p className="text-white/25 text-[10px] uppercase tracking-widest mb-3">Não inclui</p>
              <div className="space-y-2">
                {product.nao_inclui.map((item, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <X className="w-4 h-4 text-white/20 flex-shrink-0 mt-0.5" />
                    <span className="text-white/35 text-sm">{item}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Detalhes */}
          <div className="grid grid-cols-2 gap-3">
            {product.ajustes && (
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4">
                <p className="text-white/25 text-[9px] uppercase tracking-widest mb-1">Ajustes</p>
                <p className="text-white/60 text-xs">{product.ajustes}</p>
              </div>
            )}
            {product.aprovacao && (
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4">
                <p className="text-white/25 text-[9px] uppercase tracking-widest mb-1">Aprovação / Prazo</p>
                <p className="text-white/60 text-xs">{product.aprovacao}</p>
              </div>
            )}
            {product.minimo && (
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4">
                <p className="text-white/25 text-[9px] uppercase tracking-widest mb-1">Mínimo</p>
                <p className="text-white/60 text-xs">{product.minimo}</p>
              </div>
            )}
            {product.garantia && (
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4">
                <p className="text-white/25 text-[9px] uppercase tracking-widest mb-1">Garantia</p>
                <p className="text-white/60 text-xs">{product.garantia}</p>
              </div>
            )}
          </div>
        </div>

        {/* CTA */}
        <div className="flex-shrink-0 p-6 border-t border-white/[0.05] flex flex-col sm:flex-row gap-3">
          {isRecorrencia ? (
            <>
              <Link
                to="/quiz"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-bold py-3.5 rounded-2xl text-sm transition-all hover:scale-[1.01]"
              >
                Quero saber mais <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="https://wa.me/5598991733625"
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-white/[0.05] border border-white/10 hover:border-white/20 text-white font-medium py-3.5 rounded-2xl text-sm transition-all"
              >
                Falar com especialista
              </a>
            </>
          ) : (
            <>
              <Link
                to="/quiz"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-bold py-3.5 rounded-2xl text-sm transition-all hover:scale-[1.01]"
              >
                Solicitar diagnóstico <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="https://wa.me/5598991733625"
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-white/[0.05] border border-white/10 hover:border-white/20 text-white font-medium py-3.5 rounded-2xl text-sm transition-all"
              >
                Atendimento especializado
              </a>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

export default function Produtos() {
  const [activeTab, setActiveTab] = useState("recorrencia");
  const [selected, setSelected] = useState(null);

  return (
    <div className="bg-black text-white min-h-screen">
      <AnimatePresence>
        {selected && <ProductModal product={selected} onClose={() => setSelected(null)} />}
      </AnimatePresence>

      {/* Hero */}
      <section className="pt-32 pb-16 px-6 sm:px-10 relative overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[400px] bg-next-pink/8 rounded-full blur-[100px] pointer-events-none" />
        <div className="max-w-5xl mx-auto relative">
          <motion.div initial={{ opacity: 0, y: 36 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
            <p className="text-next-pink text-[10px] font-bold tracking-[0.28em] uppercase mb-5 flex items-center gap-3">
              <span className="w-6 h-px bg-next-pink" />
              Soluções
            </p>
            <h1 className="text-5xl sm:text-6xl lg:text-8xl font-black leading-[0.95] tracking-tight mb-5">
              Soluções para<br />
              <span className="bg-gradient-to-r from-next-pink via-next-purple to-next-cyan bg-clip-text text-transparent">
                cada objetivo.
              </span>
            </h1>
            <p className="text-white/40 text-lg max-w-xl leading-relaxed">
              Recorrência, projetos ou produção sob demanda — cada solução é pensada para gerar resultado real e mensurável.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Tabs */}
      <section className="pb-24 px-6 sm:px-10">
        <div className="max-w-6xl mx-auto">

          {/* Tab selector */}
          <div className="flex gap-2 mb-12 overflow-x-auto pb-1">
            {TABS.map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex-shrink-0 flex flex-col items-start gap-0.5 px-6 py-4 rounded-2xl border transition-all ${
                  activeTab === tab.key
                    ? "border-next-pink/40 bg-next-pink/10 text-white"
                    : "border-white/[0.07] bg-white/[0.02] text-white/40 hover:text-white/70 hover:border-white/15"
                }`}
              >
                <span className="font-bold text-sm">{tab.label}</span>
                <span className={`text-[10px] ${activeTab === tab.key ? "text-next-pink" : "text-white/25"}`}>{tab.desc}</span>
              </button>
            ))}
          </div>

          {/* Tab intro */}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.3 }}
            >
              {activeTab === "recorrencia" && (
                <div className="mb-8 p-5 rounded-2xl bg-next-pink/[0.05] border border-next-pink/15">
                  <p className="text-next-pink text-[10px] font-bold uppercase tracking-[0.2em] mb-1.5">Linha Assinatura</p>
                  <p className="text-white/55 text-sm leading-relaxed">Contratos mensais para gestão contínua de presença digital. Todos os planos exibem o valor mensal — sem surpresas.</p>
                </div>
              )}
              {activeTab === "projetos" && (
                <div className="mb-8 p-5 rounded-2xl bg-next-cyan/[0.05] border border-next-cyan/15">
                  <p className="text-next-cyan text-[10px] font-bold uppercase tracking-[0.2em] mb-1.5">Linha Projetos</p>
                  <p className="text-white/55 text-sm leading-relaxed">Projetos com escopo fechado, prazo definido e entrega completa. Atendimento especializado — valores sob diagnóstico.</p>
                </div>
              )}
              {activeTab === "onedemand" && (
                <div className="mb-8 p-5 rounded-2xl bg-next-purple/[0.05] border border-next-purple/15">
                  <p className="text-next-purple text-[10px] font-bold uppercase tracking-[0.2em] mb-1.5">Linha One-Demand</p>
                  <p className="text-white/55 text-sm leading-relaxed">Produções sob demanda sem vínculo mensal. Ideal para campanhas, eventos e necessidades específicas. Solicite um orçamento.</p>
                </div>
              )}

              {/* Cards grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 items-stretch">
                {CATALOG[activeTab].map((product) => (
                  <ProductCard key={product.id} product={product} onSelect={setSelected} tab={activeTab} />
                ))}
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Bottom CTA */}
          <motion.div
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            className="mt-16 text-center"
          >
            <p className="text-white/30 text-sm mb-5">Não sabe qual é o ideal para o seu momento?</p>
            <Link
              to="/quiz"
              className="inline-flex items-center gap-3 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-10 py-4 rounded-full transition-all hover:scale-105 shadow-xl shadow-next-pink/20"
            >
              Fazer diagnóstico gratuito <ArrowRight className="w-4 h-4" />
            </Link>
          </motion.div>
        </div>
      </section>
    </div>
  );
}