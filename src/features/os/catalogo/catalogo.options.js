export const PRODUCT_CATEGORIES = [
  { value: "recorrente", label: "Recorrente" },
  { value: "avulso", label: "One-Demand" },
  { value: "projeto", label: "Projeto" },
];

export const PRICE_TYPES = [
  { value: "fixo", label: "Preço fixo" },
  { value: "a_partir", label: "A partir de" },
  { value: "sob_consulta", label: "Sob consulta" },
];

export const SERVICE_OPTIONS = [
  { value: "calendario_editorial", label: "Calendário editorial" },
  { value: "coleta_pautas", label: "Coleta de pautas" },
  { value: "roteiros_personalizados", label: "Roteiros personalizados" },
  { value: "captacao_lote", label: "Captação em lote" },
  { value: "captacao_audiovisual", label: "Captação audiovisual" },
  { value: "fotografia", label: "Fotografia" },
  { value: "captacao_drone", label: "Captação aérea com drone" },
  { value: "participacao_creator", label: "Participação de creator/influenciador" },
  { value: "planejamento_conteudo", label: "Planejamento do conteúdo" },
  { value: "selecao_material", label: "Seleção e organização do material" },
  { value: "tratamento_audio_imagem", label: "Tratamento de áudio e imagem" },
  { value: "edicao_profissional", label: "Edição profissional" },
  { value: "publicacao_conteudos", label: "Publicação dos conteúdos" },
  { value: "gestao_trafego_meta", label: "Gestão de tráfego local (Meta Ads)" },
  { value: "gestao_google_ads_local", label: "Google Ads Local" },
  { value: "gestao_tiktok_ads", label: "TikTok Ads" },
  { value: "criativos_campanhas", label: "Desenvolvimento de criativos para campanhas" },
  { value: "planejamento_campanhas", label: "Planejamento das campanhas" },
  { value: "planejamento_estrategico", label: "Planejamento estratégico de marketing" },
  { value: "consultoria_marketing", label: "Consultoria de marketing" },
  { value: "otimizacao_campanhas", label: "Otimização contínua das campanhas" },
  { value: "funil_campanhas", label: "Funil de campanhas" },
  { value: "remarketing", label: "Remarketing" },
  { value: "recuperacao_leads", label: "Recuperação de leads" },
  { value: "testes_ab", label: "Testes A/B de campanhas" },
  { value: "relatorio_organico_mensal", label: "Relatório mensal de desempenho orgânico" },
  { value: "relatorio_trafego_mensal", label: "Relatório mensal de tráfego e resultados" },
  { value: "relatorio_completo", label: "Relatório completo de desempenho" },
  { value: "reuniao_mensal", label: "Reunião estratégica mensal" },
  { value: "reuniao_quinzenal", label: "Reunião estratégica quinzenal" },
  { value: "reuniao_semanal", label: "Reunião estratégica semanal" },
];

export const PROJECT_COMPONENT_OPTIONS = [
  { value: "pagina_vendas", label: "Página de vendas / Landing page" },
  { value: "site_institucional", label: "Site institucional" },
  { value: "erp", label: "ERP / Gestão operacional" },
  { value: "modulo_fiscal", label: "Módulo fiscal" },
  { value: "whatsapp_bot", label: "Bot / Automação no WhatsApp" },
  { value: "crm", label: "CRM" },
  { value: "agente_ia_basico", label: "Agente de IA básico" },
  { value: "agente_ia_avancado", label: "Agente de IA avançado" },
  { value: "base_conhecimento", label: "Base de conhecimento" },
  { value: "automacoes_fluxos", label: "Automações e fluxos" },
  { value: "integracoes_api", label: "Integrações / APIs" },
  { value: "analytics_pixel", label: "Analytics / Pixel" },
  { value: "seo", label: "SEO" },
  { value: "sistema_app", label: "Sistema / App personalizado" },
  { value: "implantacao_sistemas", label: "Implantação de sistemas" },
  { value: "consultoria_processos", label: "Consultoria de processos" },
  { value: "identidade_visual", label: "Identidade visual" },
  { value: "design_grafico", label: "Design gráfico" },
  { value: "treinamento", label: "Treinamento" },
  { value: "care_continuado", label: "Suporte de desenvolvimento" },
];

export const DELIVERABLE_CONTROL_OPTIONS = [
  { value: "lote", label: "Em lote" },
  { value: "individual", label: "Individual" },
];

export const DELIVERABLE_TYPES = [
  { value: "reels", label: "Reel", defaultName: "Reel" },
  { value: "storytelling", label: "Storytelling", defaultName: "Storytelling" },
  { value: "criativo_campanha", label: "Criativo de campanha", defaultName: "Criativo de campanha" },
  { value: "video_institucional", label: "Vídeo institucional", defaultName: "Vídeo institucional" },
  { value: "stories", label: "Story", defaultName: "Story" },
  { value: "carrossel", label: "Carrossel", defaultName: "Carrossel" },
  { value: "foto", label: "Foto", defaultName: "Foto" },
  { value: "outro", label: "Outro", defaultName: "Entregável" },
];

export function serviceLabel(value) {
  return SERVICE_OPTIONS.find((item) => item.value === value)?.label || String(value || "");
}

export function deliverableTypeLabel(value) {
  return DELIVERABLE_TYPES.find((item) => item.value === value)?.label || String(value || "Entregável");
}

export function normalizeDeliverables(product) {
  if (Array.isArray(product?.entregaveis) && product.entregaveis.length > 0) {
    return product.entregaveis
      .map((item) => ({
        tipo: String(item?.tipo || "outro"),
        nome: String(item?.nome || deliverableTypeLabel(item?.tipo)).trim(),
        quantidade: Math.max(0, Number(item?.quantidade || 0)),
        duracao_max_segundos: Math.max(0, Number(item?.duracao_max_segundos || 0)),
        controle: item?.controle === "individual" ? "individual" : "lote",
      }))
      .filter((item) => item.quantidade > 0);
  }

  const legacy = [];
  const add = (quantity, tipo, nome, duration = 0) => {
    const count = Number(quantity || 0);
    if (count > 0) legacy.push({ tipo, nome, quantidade: count, duracao_max_segundos: Number(duration || 0), controle: "individual" });
  };
  add(product?.qtd_videos, Number(product?.qtd_videos || 0) === 1 ? "reels" : "reels", "Reel", product?.duracao_max_segundos);
  add(product?.qtd_cards, "carrossel", "Carrossel");
  add(product?.qtd_stories, "stories", "Story");
  return legacy;
}

export function normalizeServices(product) {
  if (Array.isArray(product?.servicos_incluidos)) return product.servicos_incluidos.filter(Boolean);
  const services = [];
  if (product?.tem_trafego) services.push("gestao_trafego_meta");
  if (product?.inclui_consultoria) services.push("consultoria_marketing");
  if (product?.tem_relatorio) services.push(product?.relatorio_tipo === "Completo" ? "relatorio_completo" : "relatorio_organico_mensal");
  if (product?.tem_check_semanal) services.push("reuniao_semanal");
  return services;
}

export function formatDeliverablesSummary(product) {
  const deliverables = normalizeDeliverables(product);
  if (deliverables.length === 0) return "Escopo definido no projeto";
  return deliverables.map((item) => {
    const quantity = Math.max(1, Number(item.quantidade || 1));
    const duration = item.duracao_max_segundos > 0 ? ` (até ${item.duracao_max_segundos}s)` : "";
    const name = String(item.nome || deliverableTypeLabel(item.tipo));
    if (item.tipo === "foto" && item.controle === "lote") return `${name} · ${quantity} fotos`;
    if (item.tipo === "reels" && name.toLowerCase().includes("pacote")) return `${name} · ${quantity} vídeos${duration}`;
    const unitByType = {
      reels: ["Reel", "Reels"],
      storytelling: ["Storytelling", "Storytellings"],
      criativo_campanha: ["Criativo de campanha", "Criativos de campanha"],
      video_institucional: ["Vídeo principal", "Vídeos principais"],
      stories: ["Story", "Stories"],
      carrossel: ["Carrossel", "Carrosséis"],
      foto: ["Foto", "Fotos"],
    };
    const units = unitByType[item.tipo];
    const label = units ? units[quantity === 1 ? 0 : 1] : name;
    return `${quantity} ${label}${duration}`;
  }).join(" + ");
}

export function resolvePriceType(product) {
  if (["fixo", "a_partir", "sob_consulta"].includes(product?.preco_tipo)) return product.preco_tipo;
  const legacyLabel = String(product?.faixa_preco_publica || product?.preco_publico_resumo || "").trim().toLowerCase();
  if (legacyLabel.includes("sob consulta")) return "sob_consulta";
  if (legacyLabel.includes("a partir")) return "a_partir";
  return Number(product?.preco || 0) > 0 ? "fixo" : "sob_consulta";
}

export function formatPriceLabel(product) {
  const priceType = resolvePriceType(product);
  if (priceType === "sob_consulta") return "Sob consulta";
  const value = Number(product?.preco || 0);
  if (!value) return "Sob consulta";
  const formatted = `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  return priceType === "a_partir" ? `A partir de ${formatted}` : formatted;
}

export function categoryToContractType(category) {
  if (category === "recorrente") return "recorrencia";
  if (category === "projeto") return "projeto";
  return "one-demand";
}
