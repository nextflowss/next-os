import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, Check, ChevronRight } from "lucide-react";
import ThemeToggle from "../components/ThemeToggle";
import WorksShowcaseSection from "../components/WorksShowcaseSection";
import { usePublicPortfolio } from "../hooks/usePublicPortfolio";

const fadeUp = {
  hidden: { opacity: 0, y: 36 },
  show: { opacity: 1, y: 0 },
};

const pains = [
  { title: "Seu marketing aparece, mas não vira oportunidade", desc: "Conteúdo e tráfego pago sem uma direção comum geram movimento, mas não necessariamente crescimento." },
  { title: "Seu atendimento e sua operação dependem demais de trabalho manual", desc: "WhatsApp, follow-up, organização de leads e tarefas repetitivas podem consumir tempo que deveria estar no negócio." },
  { title: "Ferramentas, fornecedores e processos não conversam entre si", desc: "Marketing, design, sistemas e atendimento desconectados criam retrabalho e deixam oportunidades pelo caminho." },
];

const solutions = [
  { title: "Marketing & Audiovisual", desc: "Estratégia, conteúdo, vídeo, fotografia, drone, design e tráfego pago em Meta, Google e TikTok para gerar atenção e demanda." },
  { title: "IA & Automação", desc: "Agentes de IA, bots, WhatsApp inteligente, automações e integrações para atender, qualificar e executar processos com menos trabalho manual." },
  { title: "Sistemas & Implantação", desc: "Sites, landing pages, sistemas, apps e implantação de plataformas com consultoria, configuração e treinamento operacional." },
];

const paths = [
  { title: "Assinatura", desc: "Para empresas que precisam de consistência, estratégia e produção todos os meses.", cta: "Ver planos mensais" },
  { title: "One-Demand", desc: "Para uma produção específica, campanha, evento ou necessidade pontual.", cta: "Ver produções One-Demand" },
  { title: "Projetos", desc: "Para implantações e soluções com escopo, começo, meio e fim.", cta: "Ver projetos" },
];

const clients = [
  { name: "RX Sports", sector: "Fitness" },
  { name: "Hunt Prime", sector: "E-commerce" },
  { name: "Day Delight", sector: "Gastronomia" },
  { name: "Grill Master", sector: "Restaurante" },
  { name: "Clínica Prime", sector: "Saúde" },
  { name: "Kamaleões", sector: "Criatividade" },
];

export default function Home() {
  const { works, isLoading, error } = usePublicPortfolio();
  const homeWorks = works.filter((work) => work.destaque_home === true);
  const showcasedWorks = (homeWorks.length > 0 ? homeWorks : works).slice(0, 4);

  return (
    <div className="min-h-full overflow-hidden bg-background text-foreground">
      <ThemeToggle fixed />

      <section className="relative flex flex-col items-center justify-center px-4 pb-14 pt-20 sm:min-h-screen sm:py-16">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute left-1/2 top-1/3 h-[500px] w-[800px] -translate-x-1/2 rounded-full bg-next-pink/10 blur-[120px]" />
          <div className="absolute bottom-1/3 right-1/4 h-[400px] w-[400px] rounded-full bg-next-cyan/7 blur-[100px]" />
          <div className="absolute left-1/4 top-1/2 h-[300px] w-[300px] rounded-full bg-next-purple/7 blur-[80px]" />
        </div>

        <motion.div variants={{ show: { transition: { staggerChildren: 0.11 } } }} initial="hidden" animate="show" className="relative mx-auto mt-8 flex max-w-5xl flex-col items-center gap-6 text-center sm:mt-0">
          <motion.p variants={fadeUp} className="text-[10px] font-bold uppercase tracking-[0.28em] text-next-pink">Marketing, tecnologia e inteligência artificial</motion.p>
          <motion.h1 variants={fadeUp} className="text-[2.15rem] font-black leading-tight tracking-tight sm:text-5xl lg:text-8xl">
            Crescimento não vem<br />
            <span className="bg-gradient-to-r from-next-pink via-next-purple to-next-cyan bg-clip-text text-transparent">de uma frente só.</span>
          </motion.h1>
          <motion.p variants={fadeUp} className="max-w-3xl text-base font-bold leading-relaxed text-foreground/60 sm:text-xl">
            A Next conecta marketing digital, audiovisual, tráfego pago, sistemas e agentes de IA para ajudar empresas a vender, atender e operar melhor.
          </motion.p>
          <motion.div variants={fadeUp} className="mt-2 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link to="/quiz" className="inline-flex items-center justify-center gap-2 rounded-full bg-next-pink px-7 py-3.5 text-sm font-semibold text-white shadow-2xl shadow-next-pink/25 transition-all hover:scale-105 hover:bg-next-pink/90 sm:px-9 sm:py-4 sm:text-base">
              Descobrir o melhor caminho <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/produtos" className="inline-flex items-center justify-center gap-2 rounded-full border border-border bg-card px-7 py-3.5 text-sm font-semibold text-foreground transition-all hover:border-foreground/20 hover:bg-foreground/5 sm:px-9 sm:py-4 sm:text-base">
              Ver preços e soluções
            </Link>
          </motion.div>
          <motion.p variants={fadeUp} className="text-xs text-foreground/35">Sem fórmula pronta. Primeiro entendemos o momento do seu negócio.</motion.p>
        </motion.div>
      </section>

      <section className="border-t border-border px-4 py-14 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <motion.div initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mb-10 max-w-3xl">
            <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.28em] text-next-pink">Talvez você já tenha sentido isso</p>
            <h2 className="text-3xl font-black leading-tight sm:text-5xl">O problema nem sempre é falta de esforço. É crescimento sem conexão.</h2>
          </motion.div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {pains.map((item, index) => (
              <motion.div key={item.title} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: index * 0.08 }} className="rounded-2xl border border-border bg-card p-7">
                <div className="mb-5 flex h-8 w-8 items-center justify-center rounded-full border border-next-pink/30 bg-next-pink/10 text-next-pink">{index + 1}</div>
                <h3 className="mb-3 text-lg font-bold">{item.title}</h3>
                <p className="text-sm leading-relaxed text-foreground/55">{item.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-border px-4 py-14 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-end">
            <motion.div initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
              <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.28em] text-next-cyan">Como a Next atua</p>
              <h2 className="text-3xl font-black leading-tight sm:text-5xl">Três frentes conectadas ao mesmo objetivo: fazer o negócio avançar.</h2>
            </motion.div>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {solutions.map((item, index) => (
              <motion.div key={item.title} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: index * 0.08 }} className="group rounded-2xl border border-border bg-card p-6 transition-all hover:border-next-pink/30">
                <div className="mb-5 text-xs font-black tracking-widest text-next-pink">0{index + 1}</div>
                <h3 className="mb-2 text-lg font-bold transition-colors group-hover:text-next-pink">{item.title}</h3>
                <p className="text-sm leading-relaxed text-foreground/55">{item.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-border px-4 py-14 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <motion.div initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mb-10 text-center">
            <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.28em] text-next-pink">Escolha pelo seu momento</p>
            <h2 className="mx-auto max-w-3xl text-3xl font-black sm:text-5xl">Você não precisa contratar mais do que precisa.</h2>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-foreground/55 sm:text-base">Temos soluções mensais, produções pontuais e projetos fechados. O ponto de partida é o problema que você precisa resolver agora.</p>
          </motion.div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {paths.map((item) => (
              <div key={item.title} className="rounded-2xl border border-border bg-card p-7">
                <Check className="mb-5 h-5 w-5 text-next-cyan" />
                <h3 className="text-xl font-black">{item.title}</h3>
                <p className="mb-6 mt-3 min-h-[60px] text-sm leading-relaxed text-foreground/55">{item.desc}</p>
                <Link to="/produtos" className="inline-flex items-center gap-1.5 text-sm font-semibold text-next-pink transition-colors hover:text-next-cyan">{item.cta} <ChevronRight className="h-4 w-4" /></Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-border px-4 py-12 sm:py-20">
        <div className="mx-auto max-w-6xl">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mb-10 text-center">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.28em] text-muted-foreground">Clientes</p>
            <h2 className="text-2xl font-black sm:text-3xl">Marcas que fazem parte da nossa história.</h2>
          </motion.div>
          <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
            {clients.map((client, index) => (
              <motion.div key={client.name} initial={{ opacity: 0, scale: 0.9 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: index * 0.05 }} className="rounded-xl border border-border bg-card p-4 text-center">
                <div className="mb-1 text-xl font-black text-foreground/60">{client.name.charAt(0)}</div>
                <div className="text-[10px] font-bold text-foreground/60">{client.name}</div>
                <div className="mt-1 text-[9px] text-muted-foreground">{client.sector}</div>
              </motion.div>
            ))}
          </div>
          <div className="mt-7 text-center"><Link to="/clientes" className="inline-flex items-center gap-1.5 text-sm text-foreground transition-colors hover:text-next-pink">Conhecer clientes <ChevronRight className="h-4 w-4" /></Link></div>
        </div>
      </section>

      <section className="border-t border-border py-14 sm:py-24">
        <div className="mx-auto mb-8 max-w-6xl px-4 sm:mb-12">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <p className="mb-4 flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.28em] text-next-pink"><span className="h-px w-6 bg-next-pink" /> Cases</p>
            <h2 className="mb-3 text-3xl font-black sm:text-5xl">Antes de prometer, mostramos o trabalho.</h2>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">Veja como estratégia, criação e execução ganham forma em projetos reais.</p>
          </motion.div>
        </div>
        {showcasedWorks.length > 0 ? (
          <WorksShowcaseSection works={showcasedWorks} showDetail={false} />
        ) : (
          <div className="mx-auto max-w-6xl px-4 py-12 text-center text-sm text-muted-foreground">
            {isLoading
              ? "Carregando cases..."
              : error
                ? "Os cases estão temporariamente indisponíveis."
                : "Novos cases serão publicados em breve."}
          </div>
        )}
        <div className="mt-8 text-center sm:mt-12"><Link to="/trabalhos" className="inline-flex items-center gap-2 text-sm font-medium text-foreground transition-colors hover:text-next-pink">Ver todos os cases <ChevronRight className="h-4 w-4" /></Link></div>
      </section>

      <section className="relative overflow-hidden border-t border-border px-4 py-16 sm:py-32">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-next-pink/10 via-transparent to-next-cyan/6" />
        <div className="relative mx-auto max-w-5xl text-center">
          <motion.div initial={{ opacity: 0, scale: 0.95 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }}>
            <p className="mb-6 text-[10px] font-bold uppercase tracking-[0.28em] text-next-pink">Próximo passo</p>
            <h2 className="mx-auto mb-5 max-w-4xl text-3xl font-black leading-tight sm:text-4xl lg:text-5xl">
              Seu próximo passo pode parar de ser<span className="hidden sm:inline"><br /></span> uma dúvida e virar um plano.
            </h2>
            <p className="mx-auto mb-9 max-w-4xl text-base leading-relaxed text-foreground/55 lg:text-lg">
              Conte o que sua empresa precisa resolver agora. A gente identifica se o melhor caminho passa por marketing e tráfego pago, audiovisual, IA, automação, sistemas ou implantação — sem empurrar uma solução maior do que você precisa.
            </p>
            <div className="flex flex-col justify-center gap-3 sm:flex-row">
              <Link to="/quiz" className="inline-flex items-center justify-center gap-3 rounded-full bg-next-pink px-8 py-4 text-base font-bold text-white shadow-2xl shadow-next-pink/25 transition-all hover:scale-105 hover:bg-next-pink/90">Encontrar o melhor caminho <ArrowRight className="h-5 w-5" /></Link>
              <a href="https://wa.me/5598991733625" target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center rounded-full border border-border bg-card px-8 py-4 text-base font-semibold text-foreground transition-colors hover:border-foreground/20">Falar com a Next</a>
            </div>
          </motion.div>
        </div>
      </section>
    </div>
  );
}
