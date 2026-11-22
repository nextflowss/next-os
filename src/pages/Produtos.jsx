import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, Check, X, ChevronRight, Loader2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { formatDeliverablesSummary, formatPriceLabel, normalizeServices, serviceLabel } from "@/features/os/catalogo/catalogo.options";
import { sortCatalogByPrice } from "@/features/site/catalogo-publico";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function splitItems(str) {
  if (!str) return [];
  if (str.includes(";")) return str.split(";").map((s) => s.trim()).filter(Boolean);
  return str.split("\n").map((s) => s.trim()).filter(Boolean);
}

function isOneDemand(tipo) {
  return tipo === "one-demand" || tipo === "one_demand";
}

function getAcento(tipo) {
  if (tipo === "recorrencia" || tipo === "assinatura") return "text-next-pink";
  if (tipo === "projeto") return "text-next-cyan";
  if (isOneDemand(tipo)) return "text-next-purple";
  return "text-foreground/50";
}

function getTabKey(tipo) {
  if (tipo === "recorrencia" || tipo === "assinatura") return "recorrencia";
  if (tipo === "projeto") return "projetos";
  if (isOneDemand(tipo)) return "onedemand";
  return "onedemand";
}

function adaptItem(item) {
  const preco = formatPriceLabel(item);
  const precoPrefix = preco.startsWith("A partir de ") ? "A partir de" : "";
  const precoValue = precoPrefix ? preco.slice("A partir de ".length) : preco;
  const isSobConsulta = /^sob consulta$/i.test(precoValue.trim());
  const isRecorrencia = item.tipo_contrato === "recorrencia" || item.tipo_contrato === "assinatura";
  const services = normalizeServices(item).map(serviceLabel);
  const includes = services.length > 0 ? services : splitItems(item.inclui);
  const careText = /^(Next AI Care|Suporte de desenvolvimento)/i.test(String(item.beneficios_comerciais || ""))
    ? String(item.beneficios_comerciais).trim()
    : "";
  const careMatch = careText.match(/^Suporte de desenvolvimento disponível\s+(a partir de R\$\s*[\d.]+\/mês|sob orçamento)\.\s*(.*)$/i);
  const careTitle = careMatch ? `Suporte de desenvolvimento · ${careMatch[1]}` : (careText ? "Suporte de desenvolvimento" : "");
  const careDescription = careMatch ? careMatch[2] : careText;
  return {
    id: item.id,
    nome: item.nome_produto,
    subtitulo: item.linha || item.tipo_contrato || "",
    preco,
    preco_prefix: precoPrefix,
    preco_value: precoValue,
    preco_visible: Boolean(preco),
    preco_sob_consulta: isSobConsulta,
    resumo: item.resumo_comercial || (item.ideal_para ? `Ideal para ${item.ideal_para.toLowerCase()}.` : ""),
    care: careText,
    care_titulo: careTitle,
    care_descricao: careDescription,
    entrega: formatDeliverablesSummary(item),
    inclui: includes,
    nao_inclui: splitItems(item.nao_inclui),
    minimo: isRecorrencia && Number(item.minimo_meses || 0) > 0
      ? `Contrato mínimo de ${Number(item.minimo_meses)} ${Number(item.minimo_meses) === 1 ? "mês" : "meses"}`
      : "",
    destaque: Boolean(item.destaque_site),
    acento: getAcento(item.tipo_contrato),
    tipo_contrato: item.tipo_contrato,
    imagem: item.imagem_capa_site || "",
  };
}

// ─── Data hook ────────────────────────────────────────────────────────────────

function useProdutosPublicos() {
  return useQuery({
    queryKey: ["catalogo-publico"],
    queryFn: async () => {
      const payload = unwrapBase44FunctionResponse(
        await base44.functions.invoke("publicPortfolio", { operation: "catalog" }),
      );
      const all = Array.isArray(payload?.products) ? payload.products : [];
      return sortCatalogByPrice(
        all.filter((p) => {
          const nomeNormalizado = String(p.nome_produto || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim()
            .toLowerCase();

          return p.visivel_no_site
            && p.status === "ativo"
            && p.arquivado !== true
            && nomeNormalizado !== "gestao estrategica";
        })
      ).map(adaptItem);
    },
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });
}

// ─── Tabs config ──────────────────────────────────────────────────────────────

const TABS = [
  { key: "recorrencia", label: "Assinatura", desc: "Gestão mensal" },
  { key: "onedemand", label: "One-Demand", desc: "Sob demanda" },
  { key: "projetos", label: "Projetos", desc: "Escopo fechado" },
];

const PROJECT_GROUPS = [
  { key: "ia", label: "IA & Automação", desc: "Agentes de IA, WhatsApp inteligente, bots, automações e integrações." },
  { key: "web", label: "Web & Presença Digital", desc: "Sites institucionais, landing pages e estruturas digitais para vender e captar." },
  { key: "sistemas", label: "Sistemas & Implantação", desc: "Sistemas personalizados, ERP/CRM, implantação, consultoria e treinamento operacional." },
  { key: "marketing", label: "Marketing & Mídia Paga", desc: "Gestão de tráfego pago em Meta, Google, TikTok e operações combinadas." },
  { key: "design", label: "Design & Identidade", desc: "Logotipo, identidade visual e sistema de marca para dar consistência à comunicação." },
];

function getProjectGroup(product) {
  const name = String(product?.nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/identidade|design|logotipo/.test(name)) return "design";
  if (/midia paga|trafego/.test(name)) return "marketing";
  if (/business setup ai|ai engine|automacao whatsapp|agente/.test(name)) return "ia";
  if (/web start|site|landing/.test(name)) return "web";
  return "sistemas";
}

// ─── ProductCard ──────────────────────────────────────────────────────────────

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
          <div className="flex items-baseline gap-2 whitespace-nowrap">
            {product.preco_prefix && <span className="text-base font-bold text-foreground/60">{product.preco_prefix}</span>}
            <span className={product.preco_sob_consulta ? "text-base font-bold text-foreground/60" : "text-2xl font-black text-foreground"}>{product.preco_value}</span>
          </div>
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

// ─── ProductModal ─────────────────────────────────────────────────────────────

function ProductModal({ product, onClose }) {
  const isRecorrencia = product.tipo_contrato === "recorrencia" || product.tipo_contrato === "assinatura";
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
        onClick={(e) => e.stopPropagation()}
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
            <div className="mt-2 flex items-baseline gap-2 whitespace-nowrap">
              {product.preco_prefix && <span className="text-base font-bold text-white/55">{product.preco_prefix}</span>}
              <span className={product.preco_sob_consulta ? "text-base font-bold text-white/55" : "text-2xl font-black text-white/90"}>{product.preco_value}</span>
            </div>
          ) : (
            <p className="text-white/55 text-sm mt-2 font-medium">Atendimento consultivo · resposta rápida no WhatsApp</p>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-7 sm:p-8 space-y-7" style={{ scrollbarWidth: "none" }}>
          <p className="text-white/72 text-[15px] leading-relaxed">{product.resumo}</p>

          {product.entrega && (
            <div className="bg-white/[0.045] border border-white/[0.09] rounded-2xl p-5">
              <p className="text-white/35 text-[10px] uppercase tracking-widest mb-2 font-bold">Entrega padrão</p>
              <p className="text-white font-semibold text-sm leading-relaxed">{product.entrega}</p>
            </div>
          )}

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

          {product.care && (
            <div className="rounded-2xl border border-next-cyan/30 bg-next-cyan/[0.07] p-5">
              <p className="text-next-cyan text-[10px] uppercase tracking-widest mb-2 font-black">{product.care_titulo}</p>
              <p className="text-white font-semibold text-sm leading-relaxed">{product.care_descricao}</p>
              <p className="mt-2 text-white/50 text-xs leading-relaxed">Sem suporte ativo, novas solicitações são avaliadas e orçadas separadamente. Quando a infraestrutura permanecer sob gestão da Next, as condições de suporte são definidas no escopo contratado.</p>
            </div>
          )}

          {product.minimo && (
            <p className="border-t border-white/[0.07] pt-5 text-xs font-medium text-white/45">
              {product.minimo}
            </p>
          )}
        </div>

        {/* CTA */}
        <div className="flex-shrink-0 p-6 sm:p-7 border-t border-white/[0.08] bg-white/[0.02] flex flex-col sm:flex-row gap-3">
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
            {isRecorrencia ? "Falar com especialista" : "Atendimento especializado"}
          </a>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Produtos() {
  const [activeTab, setActiveTab] = useState("recorrencia");
  const [selected, setSelected] = useState(null);
  const { data: allProducts = [], isLoading, isError } = useProdutosPublicos();

  const grouped = useMemo(() => {
    const map = { recorrencia: [], projetos: [], onedemand: [] };
    for (const p of allProducts) {
      const key = getTabKey(p.tipo_contrato);
      if (map[key]) map[key].push(p);
    }
    return map;
  }, [allProducts]);

  const visibleTabs = TABS.filter((t) => grouped[t.key]?.length > 0);
  const currentProducts = grouped[activeTab] || [];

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
              Preços e soluções
            </p>
            <h1 className="text-5xl sm:text-6xl lg:text-8xl font-black leading-[0.95] tracking-tight mb-5">
              Encontre a solução<br />
              <span className="bg-gradient-to-r from-next-pink via-next-purple to-next-cyan bg-clip-text text-transparent">
                para o seu momento.
              </span>
            </h1>
            <p className="text-foreground/70 text-lg sm:text-xl max-w-2xl leading-relaxed">
              Compare planos mensais, produções One-Demand e projetos fechados. Veja o que está incluído e escolha com clareza o próximo passo para o seu negócio.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Tabs */}
      <section className="pb-28 px-6 sm:px-10 relative">
        <div className="max-w-7xl mx-auto relative">

          {isLoading && (
            <div className="flex items-center justify-center py-20 gap-3 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span className="text-sm">Carregando produtos...</span>
            </div>
          )}

          {isError && (
            <div className="text-center py-16 text-muted-foreground text-sm">
              Não foi possível carregar os produtos. Tente novamente mais tarde.
            </div>
          )}

          {!isLoading && !isError && (
            <>
              {/* Tab selector */}
              <div className="grid grid-cols-3 gap-2 mb-12 sm:flex sm:gap-3 overflow-visible sm:overflow-x-auto pb-2">
                {(visibleTabs.length > 0 ? visibleTabs : TABS).map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={`min-w-0 flex flex-col items-center sm:items-start gap-0.5 px-2 py-3.5 sm:flex-shrink-0 sm:px-6 sm:py-4 rounded-2xl border backdrop-blur-sm transition-all ${
                      activeTab === tab.key
                        ? "border-next-pink/55 bg-next-pink/14 text-foreground shadow-lg shadow-next-pink/10"
                        : "border-white/[0.08] bg-card/70 text-foreground/62 hover:text-foreground hover:border-next-pink/25 hover:bg-card"
                    }`}
                  >
                    <span className="font-black text-[11px] sm:text-sm whitespace-nowrap">{tab.label}</span>
                    <span className={`max-w-full truncate whitespace-nowrap text-[8px] sm:text-[10px] ${activeTab === tab.key ? "text-next-pink" : "text-muted-foreground"}`}>{tab.desc}</span>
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
                      <p className="text-foreground/75 text-sm leading-relaxed">Projetos com escopo fechado para IA e automação, web, sistemas e implantação, marketing e mídia paga ou design. O valor depende do diagnóstico e da complexidade do projeto.</p>
                    </div>
                  )}
                  {activeTab === "onedemand" && (
                    <div className="mb-8 p-6 rounded-3xl bg-next-purple/[0.07] border border-next-purple/20 shadow-[0_18px_70px_rgba(124,58,237,0.06)]">
                      <p className="text-next-purple text-[10px] font-bold uppercase tracking-[0.2em] mb-1.5">Linha One-Demand</p>
                      <p className="text-foreground/75 text-sm leading-relaxed">Produções sob demanda sem vínculo mensal. Ideal para campanhas, eventos e necessidades específicas. Solicite um orçamento.</p>
                    </div>
                  )}

                  {/* Cards grid */}
                  {currentProducts.length === 0 ? (
                    <div className="text-center py-16 text-muted-foreground text-sm">
                      Nenhum produto disponível no momento.
                    </div>
                  ) : activeTab === "projetos" ? (
                    <div className="space-y-12">
                      {PROJECT_GROUPS.map((group) => {
                        const groupProducts = currentProducts.filter((product) => getProjectGroup(product) === group.key);
                        if (groupProducts.length === 0) return null;
                        return (
                          <section key={group.key}>
                            <div className="mb-5">
                              <h2 className="text-xl font-black text-foreground">{group.label}</h2>
                              <p className="mt-1 max-w-3xl text-sm leading-relaxed text-foreground/55">{group.desc}</p>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 items-stretch">
                              {groupProducts.map((product) => (
                                <ProductCard key={product.id} product={product} onSelect={setSelected} />
                              ))}
                            </div>
                          </section>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 items-stretch">
                      {currentProducts.map((product) => (
                        <ProductCard key={product.id} product={product} onSelect={setSelected} />
                      ))}
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </>
          )}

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