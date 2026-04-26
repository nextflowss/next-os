import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, Check, X, ChevronRight } from "lucide-react";

const CATALOG = {
  recorrencia: [
    {
      id: "growth-core",
      nome: "Growth Core",
      subtitulo: "Presença",
      preco: "R$ 790/mês",
      preco_visible: true,
      resumo: "Presença digital mais ativa com vídeos em qualidade premium, apoio sazonal em datas estratégicas e postagem gerenciada.",
      entrega: "4 vídeos curtos + story sazonal",
      inclui: ["Edição premium dos vídeos", "Legendas otimizadas", "Capa personalizada", "Copy para postagem", "Postagem nas redes", "Story sazonal em datas estratégicas (Natal, Páscoa, datas comemorativas)"],
      nao_inclui: ["Tráfego pago", "Relatórios de desempenho"],
      minimo: "Contrato mínimo 6 meses",
      destaque: false,
      acento: "text-next-cyan",
    },
    {
      id: "growth-scale",
      nome: "Growth Scale",
      subtitulo: "Leads",
      preco: "R$ 1.290/mês",
      preco_visible: true,
      resumo: "Conteúdo em premium combinado com gestão de anúncios no Meta Ads para atrair clientes e gerar leads qualificados.",
      entrega: "4 vídeos curtos + consultoria marketing",
      inclui: ["Gestão de anúncios Meta Ads local", "Check mensal de estratégia e resultados", "Edição dos vídeos premium", "Legendas, capa e copy incluídos", "Postagem nas redes"],
      nao_inclui: ["Verba de anúncio (não inclusa no plano)"],
      minimo: "Contrato mínimo 6 meses",
      destaque: true,
      acento: "text-next-pink",
    },
    {
      id: "growth-elite",
      nome: "Growth Elite",
      subtitulo: "Estratégia",
      preco: "R$ 2.690/mês",
      preco_visible: true,
      resumo: "Máxima entrega de conteúdo com gestão avançada de anúncios no Meta e Google Ads, acompanhamento semanal e foco em escala.",
      entrega: "8 vídeos curtos + consultoria marketing estratégica",
      inclui: ["Gestão de anúncios Meta Ads + Google Ads", "Check semanal de estratégia e performance", "Edição dos vídeos premium", "Legendas, capa e copy incluídos", "Postagem nas redes"],
      nao_inclui: ["Verba de anúncio (não inclusa no plano)"],
      minimo: "Contrato mínimo 6 meses",
      destaque: false,
      acento: "text-next-purple",
    },
    {
      id: "growth-pro-performance",
      nome: "Growth Pro",
      subtitulo: "Performance",
      preco: "Sob consulta",
      preco_visible: false,
      resumo: "Plano personalizado onde o cliente escolhe tudo o que precisa – pode incluir filmagens com drone, participação de digital influencer, equipe de mídia e marketing completa, sites, sistemas e muito mais.",
      entrega: "Definida conforme escopo",
      inclui: ["Escolha de escopo sob medida: filmagens aéreas e terrestres, influenciador, equipe de mídia, marketing completa, sites, sistemas, etc."],
      nao_inclui: [],
      minimo: "Contrato mínimo 6 meses",
      destaque: false,
      acento: "text-next-pink",
    },
  ],
  projetos: [
    {
      id: "setup-web-start",
      nome: "Setup Web Start",
      subtitulo: "Projetos",
      preco_visible: false,
      resumo: "Sistemas de atendimento e organização sem módulo fiscal, para facilitar a gestão e mensurar dados.",
      entrega: "Sistema de PDV + WhatsApp integrado",
      inclui: ["Sistema PDV/Delivery", "Até 20 itens cadastrados", "Treinamento operacional", "Bot WhatsApp integrado ao Android", "Hospedagem guiada"],
      nao_inclui: ["Site ou e-commerce", "Integração com CRM", "Gestão de conteúdo mensal"],
      ajustes: "2 rodadas de revisão",
      aprovacao: "Entrega em 10 dias úteis",
      garantia: "20 dias de suporte técnico",
      destaque: false,
      acento: "text-foreground/50",
    },
    {
      id: "setup-essentials",
      nome: "Setup Essentials",
      subtitulo: "Projetos",
      preco_visible: false,
      resumo: "Presença digital profissional completa: Landing page estruturada, integração de ferramentas e base pronta para captar leads e escalar.",
      entrega: "Landing page profissional + Formulários + Automação de leads",
      inclui: ["Landing page profissional com estrutura personalizada", "Até 3 seções com foco comercial", "Formulários", "SEO on-page avançado", "Analytics configurado", "Treinamento de uso"],
      nao_inclui: ["E-commerce", "Automações complexas de WhatsApp", "Gestão de conteúdo mensal"],
      ajustes: "3 rodadas de revisão",
      aprovacao: "Entrega em 20 dias úteis",
      garantia: "40 dias de suporte técnico",
      destaque: true,
      acento: "text-next-cyan",
    },
    {
      id: "next-ai-engine",
      nome: "Next AI Engine",
      subtitulo: "Projetos",
      preco_visible: false,
      resumo: "Agente de IA para WhatsApp que atende, qualifica leads, agenda e vende no piloto automático — 24h por dia, sem parar.",
      entrega: "Agente de IA para WhatsApp + funil automatizado",
      inclui: ["Agente de IA para WhatsApp com atendimento automatizado", "Funil de qualificação e triagem de leads", "Respostas automáticas e agendamento integrado", "Integração com CRM", "Relatório de conversas e qualificação", "Configuração de tags e segmentação", "Treinamento completo da equipe"],
      nao_inclui: ["Gestão de tráfego mensal", "Produção de conteúdo recorrente"],
      ajustes: "Incluídas por 30 dias",
      aprovacao: "Entrega em 25 dias úteis",
      garantia: "60 dias de suporte técnico",
      destaque: false,
      acento: "text-next-pink",
    },
    {
      id: "setup-business-flow",
      nome: "Setup Business Flow",
      subtitulo: "Projetos",
      preco_visible: false,
      resumo: "Operação comercial completa: site profissional, CRM, chatbot para WhatsApp com qualificação de leads e automações para escalar vendas.",
      entrega: "Site profissional + CRM + Agente de IA para WhatsApp",
      inclui: ["Site profissional completo", "CRM configurado e integrado", "Agente de IA para WhatsApp com atendimento e vendas", "Qualificação e triagem de leads", "Dashboard de vendas", "Integração com plataformas de anúncios", "Treinamento completo da equipe"],
      nao_inclui: ["Gestão mensal de tráfego", "Produção de conteúdo recorrente"],
      ajustes: "Incluídas por 60 dias",
      aprovacao: "Entrega em 35 dias úteis",
      garantia: "90 dias de suporte técnico",
      destaque: false,
      acento: "text-next-purple",
    },

    // Pacotes de Branding
    {
      id: "branding-master",
      nome: "Branding Master",
      subtitulo: "Branding",
      preco: "R$ 500",
      preco_visible: true,
      resumo: "Branding essencial para negócios que querem sair do improviso e construir uma presença visual mais profissional.",
      entrega: "2 opções de logotipo + consultoria essencial de marca",
      inclui: [
        "2 opções de logotipo",
        "2 rodadas de ajustes",
        "Consultoria essencial de marca",
        "Análise rápida do segmento",
        "Direção visual da marca",
        "Paleta de cores e tipografia",
        "Variações do logo",
        "Mockups básicos: papel timbrado, uniforme e cartão"
      ],
      nao_inclui: [
        "Manual completo da marca",
        "Logotipo animado",
        "Pacote de posts/stories",
        "Consultoria avançada de posicionamento"
      ],
      ajustes: "2 rodadas de revisão",
      aprovacao: "Entrega em até 5 dias úteis",
      garantia: "30 dias de suporte para ajustes básicos",
      destaque: false,
      acento: "text-next-cyan",
    },
    {
      id: "branding-pro",
      nome: "Branding Pro",
      subtitulo: "Branding",
      preco: "R$ 1.200",
      preco_visible: true,
      resumo: "Branding estratégico para empresas que querem uma marca mais forte, consistente e com direção clara de comunicação.",
      entrega: "3 opções de logotipo + manual da marca + consultoria estratégica",
      inclui: [
        "Tudo do Branding Master",
        "3 opções de logotipo",
        "3 rodadas de ajustes",
        "Consultoria estratégica de marca",
        "Posicionamento básico da marca",
        "Diferencial competitivo",
        "Percepção desejada",
        "Manual da marca",
        "Aplicações avançadas: fachada, crachá, sacola, flyer e papelaria"
      ],
      nao_inclui: [
        "Logotipo animado",
        "Pacote de posts/stories",
        "Estratégia completa de lançamento"
      ],
      ajustes: "3 rodadas de revisão",
      aprovacao: "Entrega em até 7 dias úteis",
      garantia: "60 dias de suporte para aplicação",
      destaque: false,
      acento: "text-next-purple",
    },
    {
      id: "branding-premium",
      nome: "Branding Premium",
      subtitulo: "Branding",
      preco: "R$ 2.500",
      preco_visible: true,
      resumo: "Branding completo para empresas que desejam impacto visual, presença destacada e uma marca pronta para se posicionar no mercado.",
      entrega: "4 opções de logotipo + logo animado + manual completo + kit de lançamento",
      inclui: [
        "Tudo do Branding Pro",
        "4 opções de logotipo",
        "Ajustes ilimitados durante o projeto",
        "Consultoria avançada de branding",
        "Proposta de valor",
        "Personalidade da marca",
        "Tom de voz",
        "Frase central ou slogan",
        "Logotipo animado",
        "Manual completo da marca",
        "Kit de 20 posts/stories para lançamento",
        "Mockups premium e aplicações completas"
      ],
      nao_inclui: [
        "Gestão mensal de redes sociais",
        "Tráfego pago",
        "Impressão dos materiais",
        "Registro de marca no INPI"
      ],
      ajustes: "Ajustes ilimitados durante o projeto",
      aprovacao: "Entrega em até 10 dias úteis",
      garantia: "90 dias de suporte para aplicação",
      destaque: true,
      acento: "text-next-pink",
    },
    {
      id: "branding-360",
      nome: "Branding 360",
      subtitulo: "Branding",
      preco: "Sob consulta",
      preco_visible: false,
      resumo: "Projeto completo de branding para empresas que querem construir uma marca forte, estratégica, memorável e preparada para crescer.",
      entrega: "Estratégia de marca + identidade visual completa + direção de comunicação",
      inclui: [
        "Diagnóstico completo da marca e do mercado",
        "Estratégia de posicionamento",
        "Público ideal e percepção desejada",
        "Proposta de valor",
        "Slogan ou frase central da marca",
        "Tom de voz e personalidade da marca",
        "Direção criativa da identidade visual",
        "Logotipo e variações",
        "Manual completo da marca",
        "Aplicações digitais e impressas",
        "Direção para Instagram, WhatsApp e anúncios",
        "Estratégia de lançamento da marca",
        "Possibilidade de incluir site, tráfego, social media, vídeo, drone, influencer e automações"
      ],
      nao_inclui: [
        "Impressão dos materiais",
        "Verba de tráfego pago",
        "Registro de marca no INPI"
      ],
      ajustes: "Conforme etapas aprovadas",
      aprovacao: "Sob diagnóstico, conforme escopo",
      garantia: "Suporte conforme escopo contratado",
      destaque: false,
      acento: "text-next-cyan",
    },
    {
      id: "reels-premium",
      nome: "Reels Premium",
      subtitulo: "One-Demand",
      preco_visible: false,
      resumo: "Produção episódica de reels de alta qualidade para campanhas, lançamentos ou séries de conteúdo.",
      entrega: "Um reels com edição cinematográfica",
      inclui: ["Captação com equipe especializada", "Edição com motion e efeitos", "A partir de 1 reels", "Entrega em até 3 dias úteis", "Legendas e adaptação para stories", "Versão horizontal ou vertical"],
      nao_inclui: ["Gestão mensal de redes sociais", "Tráfego pago"],
      ajustes: "1 rodada de ajuste por peça",
      aprovacao: "Sob demanda — sem vínculo mensal",
      destaque: false,
      acento: "text-next-pink",
    },
    {
     id: "skyline-capture",
      nome: "Skyline Capture",
      subtitulo: "One-Demand",
      preco_visible: false,
      resumo: "Cobertura áerea de eventos ou imóveis com vídeo premium e pacote de fotos, utilizando equipe aérea e terrestre.",
      entrega: "Vídeo áereo + pacote de fotos",
      inclui: ["Filmagens com drone e equipe terrestre", "Edição premium", "Pacote de fotos em alta resolução"],
      nao_inclui: ["Tráfego pago"],
      ajustes: "1 rodada",
      aprovacao: "Sujeito a condições climáticas e autorização de voo",
      destaque: false,
      acento: "text-next-cyan",
    },
    {
      id: "visionary-360",
      nome: "Visionary 360",
      subtitulo: "One-Demand",
      preco_visible: false,
      resumo: "Cobertura áerea completa de eventos com produção audiovisual premium e participação de influenciadores.",
      entrega: "Vídeo áereo + equipe de mídia (foto e vídeo) + influenciador",
      inclui: ["Filmagens com drone e equipe terrestre", "Participação de influenciador", "Copy, legendas e planejamento do roteiro"],
      nao_inclui: ["Tráfego pago"],
      ajustes: "Tempo real",
      aprovacao: "Sob demanda — agendamento prévio obrigatório",
      destaque: true,
      acento: "text-next-cyan",
    },
  ],
};

const TABS = [
  { key: "recorrencia", label: "Assinatura", desc: "Gestão mensal" },
  { key: "projetos", label: "Projetos", desc: "Escopo fechado" },
  { key: "onedemand", label: "One-Demand", desc: "Sob demanda" },
];

function ProductCard({ product, onSelect }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      className={`relative group cursor-pointer overflow-hidden bg-gradient-to-br from-card via-card to-background/95 border rounded-[2rem] p-7 sm:p-8 transition-all duration-300 hover:-translate-y-1 hover:scale-[1.01] hover:shadow-[0_24px_80px_rgba(236,0,140,0.12)] flex flex-col h-full min-h-[285px] ${
        product.destaque ? "border-next-pink/60 shadow-[0_18px_60px_rgba(236,0,140,0.14)]" : "border-white/[0.08] hover:border-next-pink/35"
      }`}
      onClick={() => onSelect(product)}
    >
      <div className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-[radial-gradient(circle_at_top_right,rgba(236,0,140,0.16),transparent_34%),radial-gradient(circle_at_bottom_left,rgba(0,224,255,0.10),transparent_34%)]" />

      {product.destaque && (
        <div className="absolute top-5 right-5 z-10 bg-next-pink text-white text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full shadow-lg shadow-next-pink/25">
          Mais popular
        </div>
      )}

      <div className="relative z-10 mb-5">
        <p className={`text-[10px] font-black uppercase tracking-[0.24em] mb-2 ${product.acento}`}>
          {product.subtitulo}
        </p>
        <h3 className="text-2xl font-black leading-tight mb-3 text-foreground group-hover:text-next-pink transition-colors duration-300">
          {product.nome}
        </h3>
        {product.preco_visible ? (
          <p className="text-2xl font-black text-foreground">{product.preco}</p>
        ) : (
          <p className="text-foreground/65 text-sm font-semibold">Atendimento especializado</p>
        )}
      </div>

      <p className="relative z-10 text-foreground/72 text-sm leading-relaxed flex-1">{product.resumo}</p>

      <div className="relative z-10 flex items-center justify-between mt-6 pt-4 border-t border-white/[0.06]">
        <span className="text-foreground/55 text-xs max-w-[75%] leading-snug">{product.entrega?.split("+")[0]?.trim()}</span>
        <div className="w-9 h-9 rounded-full bg-white/[0.06] border border-white/[0.08] group-hover:bg-next-pink/18 group-hover:border-next-pink/40 flex items-center justify-center transition-all">
          <ChevronRight className="w-4 h-4 text-foreground/40 group-hover:text-next-pink transition-colors" />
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
      style={{ backgroundColor: "rgba(0,0,0,0.9)", backdropFilter: "blur(18px)" }}
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 40, opacity: 0, scale: 0.97 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className="force-dark-surface relative w-full md:max-w-3xl rounded-t-[2rem] md:rounded-[2rem] border border-white/[0.12] overflow-hidden flex flex-col shadow-[0_30px_120px_rgba(0,0,0,0.75)]"
        style={{ maxHeight: "92dvh", background: "linear-gradient(145deg,#090909 0%,#050505 100%)" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="relative flex-shrink-0 p-8 sm:p-10 pb-7 bg-[radial-gradient(circle_at_top_left,rgba(236,0,140,0.20),transparent_35%),linear-gradient(135deg,rgba(255,255,255,0.05),transparent)]">
          <button
            onClick={onClose}
            className="absolute top-5 right-5 w-10 h-10 rounded-2xl bg-white/[0.06] backdrop-blur-md border border-white/10 flex items-center justify-center text-white/60 hover:text-white hover:bg-white/[0.10] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
          <p className={`text-[10px] font-black uppercase tracking-[0.24em] mb-2 ${product.acento}`}>{product.subtitulo}</p>
          <h2 className="text-3xl sm:text-4xl font-black text-white leading-tight mb-2">{product.nome}</h2>
          {product.preco_visible ? (
            <p className="text-2xl font-black text-white/90 mt-2">{product.preco}</p>
          ) : (
            <p className="text-white/55 text-sm mt-2 font-medium">Atendimento consultivo · resposta rápida no WhatsApp</p>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-7 sm:p-8 space-y-7" style={{ scrollbarWidth: "none" }}>
          <p className="text-white/72 text-[15px] leading-relaxed">{product.resumo}</p>

          <div className="bg-white/[0.045] border border-white/[0.09] rounded-2xl p-5">
            <p className="text-white/35 text-[10px] uppercase tracking-widest mb-2 font-bold">Entrega padrão</p>
            <p className="text-white font-semibold text-sm leading-relaxed">{product.entrega}</p>
          </div>

          {product.inclui?.length > 0 && (
            <div>
              <p className="text-white/38 text-[10px] uppercase tracking-widest mb-3 font-bold">Inclui</p>
              <div className="space-y-2">
                {product.inclui.map((item, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <Check className="w-4 h-4 text-next-cyan flex-shrink-0 mt-0.5" />
                    <span className="text-white/70 text-sm leading-relaxed">{item}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {product.nao_inclui?.length > 0 && (
            <div>
              <p className="text-white/38 text-[10px] uppercase tracking-widest mb-3 font-bold">Não inclui</p>
              <div className="space-y-2">
                {product.nao_inclui.map((item, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <X className="w-4 h-4 text-white/20 flex-shrink-0 mt-0.5" />
                    <span className="text-white/45 text-sm leading-relaxed">{item}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {product.ajustes && (
              <div className="bg-white/[0.04] border border-white/[0.08] rounded-xl p-4">
                <p className="text-white/25 text-[9px] uppercase tracking-widest mb-1">Ajustes</p>
                <p className="text-white/68 text-xs">{product.ajustes}</p>
              </div>
            )}
            {product.aprovacao && (
              <div className="bg-white/[0.04] border border-white/[0.08] rounded-xl p-4">
                <p className="text-white/25 text-[9px] uppercase tracking-widest mb-1">Aprovação / Prazo</p>
                <p className="text-white/68 text-xs">{product.aprovacao}</p>
              </div>
            )}
            {product.minimo && (
              <div className="bg-white/[0.04] border border-white/[0.08] rounded-xl p-4">
                <p className="text-white/25 text-[9px] uppercase tracking-widest mb-1">Mínimo</p>
                <p className="text-white/68 text-xs">{product.minimo}</p>
              </div>
            )}
            {product.garantia && (
              <div className="bg-white/[0.04] border border-white/[0.08] rounded-xl p-4">
                <p className="text-white/25 text-[9px] uppercase tracking-widest mb-1">Garantia</p>
                <p className="text-white/68 text-xs">{product.garantia}</p>
              </div>
            )}
          </div>
        </div>

        {/* CTA */}
        <div className="flex-shrink-0 p-6 sm:p-7 border-t border-white/[0.08] bg-white/[0.02] flex flex-col sm:flex-row gap-3">
          {isRecorrencia ? (
            <>
              <Link
                to="/quiz"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-black py-4 rounded-2xl text-sm transition-all hover:scale-[1.01] shadow-lg shadow-next-pink/20"
              >
                Quero saber mais <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="https://wa.me/5598991733625"
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-white/[0.06] border border-white/10 hover:border-white/25 hover:bg-white/[0.09] text-white font-semibold py-4 rounded-2xl text-sm transition-all"
              >
                Falar com especialista
              </a>
            </>
          ) : (
            <>
              <Link
                to="/quiz"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-black py-4 rounded-2xl text-sm transition-all hover:scale-[1.01] shadow-lg shadow-next-pink/20"
              >
                Quero saber mais <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="https://wa.me/5598991733625"
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-white/[0.06] border border-white/10 hover:border-white/25 hover:bg-white/[0.09] text-white font-semibold py-4 rounded-2xl text-sm transition-all"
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
    <div className="relative bg-background text-foreground min-h-screen overflow-hidden">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_10%_10%,rgba(236,0,140,0.10),transparent_28%),radial-gradient(circle_at_90%_20%,rgba(0,224,255,0.08),transparent_26%),linear-gradient(180deg,rgba(255,255,255,0.025),transparent_22%)]" />
      <AnimatePresence>
        {selected && <ProductModal product={selected} onClose={() => setSelected(null)} />}
      </AnimatePresence>

      {/* Hero */}
      <section className="pt-24 pb-16 px-6 sm:px-10 relative overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[900px] h-[460px] bg-next-pink/10 rounded-full blur-[120px] pointer-events-none" />
        <div className="max-w-7xl mx-auto relative">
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
            <p className="text-foreground/70 text-lg sm:text-xl max-w-2xl leading-relaxed">
              Recorrência, projetos ou produção sob demanda — cada solução é pensada para gerar resultado real e mensurável.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Tabs */}
      <section className="pb-28 px-6 sm:px-10 relative">
        <div className="max-w-7xl mx-auto relative">

          {/* Tab selector */}
          <div className="flex gap-3 mb-12 overflow-x-auto pb-2">
            {TABS.map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex-shrink-0 flex flex-col items-start gap-0.5 px-6 py-4 rounded-2xl border backdrop-blur-sm transition-all ${
                  activeTab === tab.key
                    ? "border-next-pink/55 bg-next-pink/14 text-foreground shadow-lg shadow-next-pink/10"
                    : "border-white/[0.08] bg-card/70 text-foreground/62 hover:text-foreground hover:border-next-pink/25 hover:bg-card"
                }`}
              >
                <span className="font-black text-sm">{tab.label}</span>
                <span className={`text-[10px] ${activeTab === tab.key ? "text-next-pink" : "text-muted-foreground"}`}>{tab.desc}</span>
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
                <div className="mb-8 p-6 rounded-3xl bg-next-pink/[0.07] border border-next-pink/20 shadow-[0_18px_70px_rgba(236,0,140,0.08)]">
                  <p className="text-next-pink text-[10px] font-bold uppercase tracking-[0.2em] mb-1.5">Linha Assinatura</p>
                  <p className="text-foreground/75 text-sm leading-relaxed">Contratos mensais para gestão contínua de presença digital. Todos os planos exibem o valor mensal — sem surpresas.</p>
                </div>
              )}
              {activeTab === "projetos" && (
                <div className="mb-8 p-6 rounded-3xl bg-next-cyan/[0.07] border border-next-cyan/20 shadow-[0_18px_70px_rgba(0,224,255,0.06)]">
                  <p className="text-next-cyan text-[10px] font-bold uppercase tracking-[0.2em] mb-1.5">Linha Projetos</p>
                  <p className="text-foreground/75 text-sm leading-relaxed">Projetos com escopo fechado, prazo definido e entrega completa. Atendimento especializado — valores sob diagnóstico.</p>
                </div>
              )}
              {activeTab === "onedemand" && (
                <div className="mb-8 p-6 rounded-3xl bg-next-purple/[0.07] border border-next-purple/20 shadow-[0_18px_70px_rgba(124,58,237,0.06)]">
                  <p className="text-next-purple text-[10px] font-bold uppercase tracking-[0.2em] mb-1.5">Linha One-Demand</p>
                  <p className="text-foreground/75 text-sm leading-relaxed">Produções sob demanda sem vínculo mensal. Ideal para campanhas, eventos e necessidades específicas. Solicite um orçamento.</p>
                </div>
              )}

              {/* Cards grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 items-stretch">
                {CATALOG[activeTab].map((product) => (
                  <ProductCard key={product.id} product={product} onSelect={setSelected} />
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
            <p className="text-foreground/65 text-sm mb-5">Não sabe qual é o ideal para o seu momento?</p>
            <Link
              to="/quiz"
              className="inline-flex items-center gap-3 bg-next-pink hover:bg-next-pink/90 text-white font-black px-10 py-4 rounded-full transition-all hover:scale-105 shadow-xl shadow-next-pink/25"
            >
              Quero saber mais <ArrowRight className="w-4 h-4" />
            </Link>
          </motion.div>
        </div>
      </section>
    </div>
  );
}
