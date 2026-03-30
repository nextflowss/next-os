import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, X, Check } from "lucide-react";
import { base44 } from "@/api/base44Client";

const fallbackProducts = [
  {
    id: "1",
    nome_produto: "Social Media Essencial",
    resumo_comercial: "Gestão completa das redes sociais com produção de conteúdo, estratégia editorial e relatórios mensais.",
    beneficios_comerciais: "Presença consistente, engajamento crescente, comunicação profissional",
    faixa_preco_publica: "A partir de R$1.200/mês",
    inclui: "12 posts por mês, 8 stories, relatório mensal, planejamento editorial",
    destaque_site: true,
  },
  {
    id: "2",
    nome_produto: "Tráfego Pro",
    resumo_comercial: "Campanhas estratégicas no Meta Ads e Google Ads para atrair clientes qualificados e aumentar as vendas.",
    beneficios_comerciais: "Mais leads, mais clientes, ROI mensurável",
    faixa_preco_publica: "A partir de R$800/mês + verba",
    inclui: "Gestão de campanhas, criativos, relatório semanal, otimização contínua",
    destaque_site: false,
  },
  {
    id: "3",
    nome_produto: "Conteúdo Premium",
    resumo_comercial: "Produção de vídeos, reels e artes de alta qualidade para posicionar sua marca como referência.",
    beneficios_comerciais: "Autoridade digital, mais alcance, conteúdo que converte",
    faixa_preco_publica: "A partir de R$2.500/mês",
    inclui: "8 vídeos/reels, 12 artes, legendas estratégicas, calendário editorial",
    destaque_site: true,
  },
];

function ProductModal({ product, onClose }) {
  const benefits = product.beneficios_comerciais?.split(",") || [];
  const includes = product.inclui?.split(",") || [];
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 40, opacity: 0, scale: 0.95 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 40, opacity: 0 }}
        className="bg-[#0a0a0a] border border-white/10 rounded-3xl max-w-2xl w-full p-8 relative"
        onClick={e => e.stopPropagation()}
      >
        <button onClick={onClose} className="absolute top-6 right-6 text-white/40 hover:text-white">
          <X className="w-6 h-6" />
        </button>
        <div className="mb-6">
          <p className="text-next-pink text-xs font-bold uppercase tracking-widest mb-2">Solução NEXT</p>
          <h2 className="text-3xl font-black">{product.nome_produto}</h2>
          {product.faixa_preco_publica && (
            <p className="text-next-cyan font-semibold mt-2">{product.faixa_preco_publica}</p>
          )}
        </div>
        <p className="text-white/60 leading-relaxed mb-6">{product.resumo_comercial}</p>
        {benefits.length > 0 && (
          <div className="mb-6">
            <p className="text-white/30 text-xs uppercase tracking-widest mb-3">Benefícios</p>
            <div className="flex flex-wrap gap-2">
              {benefits.map((b, i) => (
                <span key={i} className="bg-next-pink/10 border border-next-pink/20 text-next-pink text-xs px-3 py-1 rounded-full">{b.trim()}</span>
              ))}
            </div>
          </div>
        )}
        {includes.length > 0 && (
          <div className="mb-8">
            <p className="text-white/30 text-xs uppercase tracking-widest mb-3">Inclui</p>
            <div className="space-y-2">
              {includes.map((inc, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-next-cyan flex-shrink-0" />
                  <span className="text-white/60 text-sm">{inc.trim()}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="flex gap-3 pt-4 border-t border-white/5">
          <Link
            to="/quiz"
            onClick={onClose}
            className="flex-1 inline-flex items-center justify-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-6 py-3 rounded-full text-sm transition-all"
          >
            Quero saber mais <ArrowRight className="w-4 h-4" />
          </Link>
          <a
            href="https://wa.me/5598991733625"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="flex-1 inline-flex items-center justify-center gap-2 bg-white/8 hover:bg-white/15 text-white font-semibold px-6 py-3 rounded-full text-sm transition-all border border-white/10"
          >
            WhatsApp
          </a>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default function Produtos() {
  const [products, setProducts] = useState(fallbackProducts);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    base44.entities.Catalogo.filter({ visivel_no_site: true }).then(data => {
      if (data && data.length > 0) setProducts(data);
    }).catch(() => {});
  }, []);

  return (
    <div className="bg-black text-white min-h-screen">
      <AnimatePresence>
        {selected && <ProductModal product={selected} onClose={() => setSelected(null)} />}
      </AnimatePresence>

      <section className="py-32 px-4">
        <div className="max-w-7xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} className="text-center mb-20">
            <p className="text-next-pink text-xs font-bold tracking-widest uppercase mb-4">O que oferecemos</p>
            <h1 className="text-5xl sm:text-7xl font-black leading-tight mb-6">
              Soluções para<br />
              <span className="bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">cada objetivo.</span>
            </h1>
            <p className="text-white/50 text-xl max-w-xl mx-auto">
              Escolha o caminho certo para sua marca. Cada solução é pensada para gerar resultado real.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {products.sort((a, b) => (b.destaque_site ? 1 : 0) - (a.destaque_site ? 1 : 0)).map((p, i) => (
              <motion.div
                key={p.id || i}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                className={`group relative bg-white/[0.03] border rounded-3xl p-8 cursor-pointer transition-all hover:scale-[1.02] ${
                  p.destaque_site ? "border-next-pink/30 hover:border-next-pink/60" : "border-white/8 hover:border-white/20"
                }`}
                onClick={() => setSelected(p)}
              >
                {p.destaque_site && (
                  <div className="absolute top-6 right-6 bg-next-pink text-white text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full">
                    Destaque
                  </div>
                )}
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-next-pink/20 to-next-cyan/10 border border-white/10 flex items-center justify-center mb-6">
                  <span className="text-xl">✦</span>
                </div>
                <h3 className="text-xl font-black mb-3 group-hover:text-next-pink transition-colors">{p.nome_produto}</h3>
                <p className="text-white/50 text-sm leading-relaxed mb-4">{p.resumo_comercial}</p>
                {p.faixa_preco_publica && (
                  <p className="text-next-cyan text-sm font-semibold mb-4">{p.faixa_preco_publica}</p>
                )}
                <div className="flex items-center gap-2 text-next-pink text-sm font-medium opacity-0 group-hover:opacity-100 transition-all">
                  Ver detalhes <ArrowRight className="w-4 h-4" />
                </div>
              </motion.div>
            ))}
          </div>

          <motion.div initial={{ opacity: 0 }} whileInView={{ opacity: 1 }} viewport={{ once: true }} className="mt-16 text-center">
            <p className="text-white/30 mb-4">Não sabe qual escolher?</p>
            <Link
              to="/quiz"
              className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-8 py-4 rounded-full transition-all hover:scale-105 shadow-lg shadow-next-pink/30"
            >
              Faça o quiz e descubra <ArrowRight className="w-4 h-4" />
            </Link>
          </motion.div>
        </div>
      </section>
    </div>
  );
}