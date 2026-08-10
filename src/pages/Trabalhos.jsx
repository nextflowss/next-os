import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import WorksShowcaseSection from "../components/WorksShowcaseSection";
import { usePublicPortfolio } from "../hooks/usePublicPortfolio";

export default function Trabalhos() {
  const { works, isLoading, error } = usePublicPortfolio();

  return (
    <div className="bg-background text-foreground min-h-screen">

      {/* Header */}
      <section className="pt-20 pb-16 px-6 sm:px-10 max-w-5xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 36 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        >
          <p className="text-next-pink text-[10px] font-bold tracking-[0.28em] uppercase mb-5 flex items-center gap-3">
            <span className="w-6 h-px bg-next-pink" />
            Cases
          </p>
          <h1 className="text-5xl sm:text-6xl lg:text-8xl font-black leading-none tracking-tight mb-6">
            Cases que mostram<br />
            <span className="bg-gradient-to-r from-next-pink via-next-purple to-next-cyan bg-clip-text text-transparent">
              como pensamos.
            </span>
          </h1>
          <p className="text-foreground/55 text-lg max-w-xl leading-relaxed">
            Projetos reais para você entender o problema, a estratégia e como a solução ganhou forma. Selecione um case para ver a história completa.
          </p>
        </motion.div>
      </section>

      {/* Cases — mesma experiência visual da Home */}
      <section className="pb-8">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3, duration: 0.6 }}
        >
          {works.length > 0 ? (
            <WorksShowcaseSection works={works} showDetail={false} />
          ) : (
            <div className="mx-auto max-w-5xl px-6 py-16 text-center text-sm text-muted-foreground">
              {isLoading
                ? "Carregando cases..."
                : error
                  ? "Os cases estão temporariamente indisponíveis."
                  : "Novos cases serão publicados em breve."}
            </div>
          )}
        </motion.div>
      </section>

      {/* CTA */}
      <section className="py-28 px-6 text-center relative">
        <div className="absolute inset-0 bg-gradient-to-t from-next-pink/6 via-transparent to-transparent pointer-events-none" />
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="relative max-w-xl mx-auto"
        >
          <p className="text-foreground/40 text-sm mb-3">Viu algum desafio parecido com o seu?</p>
          <h2 className="text-3xl sm:text-4xl font-black mb-8 leading-tight">
            Vamos pensar no próximo case juntos.
          </h2>
          <Link
            to="/quiz"
            className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-10 py-4 rounded-full transition-all hover:scale-105 shadow-xl shadow-next-pink/20"
          >
            Quero saber mais <ArrowRight className="w-4 h-4" />
          </Link>
        </motion.div>
      </section>
    </div>
  );
}