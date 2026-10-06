import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, Check } from "lucide-react";

const principles = [
  { title: "Estratégia antes da execução", desc: "Antes de indicar conteúdo, tráfego, IA ou sistema, entendemos o problema do negócio e o resultado que precisa ser alcançado." },
  { title: "Marketing que gera demanda", desc: "Conteúdo, audiovisual, design e tráfego pago trabalham juntos para tornar a marca mais clara, presente e capaz de gerar oportunidades." },
  { title: "Tecnologia que reduz atrito", desc: "Agentes de IA, automações, sites e sistemas entram quando ajudam a vender, atender ou operar melhor — não só porque a tecnologia existe." },
  { title: "Implantação com acompanhamento", desc: "Quando a solução já existe, ajudamos a escolher, configurar, integrar e treinar a equipe para colocar a operação para funcionar." },
];

const frustrations = [
  "Você investe em marketing ou tráfego pago, mas não consegue enxergar o que realmente está funcionando.",
  "Seu atendimento depende demais de WhatsApp manual, memória e tarefas repetitivas.",
  "Você usa sistemas e ferramentas, mas eles não estão bem implantados ou não conversam entre si.",
  "Você sabe que precisa avançar no digital, mas não sabe se o próximo passo é marketing, IA, automação ou sistema.",
];

export default function Sobre() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <section className="relative overflow-hidden px-4 py-20 sm:py-28">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-next-pink/10 via-transparent to-next-cyan/5" />
        <div className="relative mx-auto max-w-5xl">
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
            <p className="mb-6 text-xs font-bold uppercase tracking-widest text-next-pink">Sobre nós</p>
            <h1 className="mb-7 max-w-4xl text-3xl font-black leading-[1.04] sm:text-5xl">
              A Next nasceu para conectar o que normalmente fica separado:
              <span className="mt-3 block bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">marketing, tecnologia e operação.</span>
            </h1>
            <p className="max-w-3xl text-base leading-relaxed text-foreground/60 sm:text-lg">
              Vimos empresas contratando conteúdo, tráfego, sistemas e ferramentas em lugares diferentes, sem alguém conectando tudo ao objetivo do negócio. A Next nasceu para ocupar esse espaço.
            </p>
          </motion.div>
        </div>
      </section>

      <section className="border-t border-border px-4 py-16 sm:py-24">
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-12 lg:grid-cols-2 lg:gap-16">
          <motion.div initial={{ opacity: 0, x: -30 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}>
            <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.28em] text-next-cyan">A dor que deu origem à Next</p>
            <h2 className="mb-6 text-2xl font-black leading-tight sm:text-4xl">Crescimento precisa de clareza antes de ferramenta.</h2>
            <div className="space-y-4 text-base leading-relaxed text-foreground/60">
              <p>Quando cada frente trabalha com um objetivo diferente, a empresa se movimenta — mas cria retrabalho, custo e pouca previsibilidade.</p>
              <p>Por isso, começamos pelo problema do negócio. Depois decidimos se a resposta passa por comunicação, tráfego pago, audiovisual, IA, automação, site, sistema ou implantação.</p>
            </div>
          </motion.div>

          <motion.div initial={{ opacity: 0, x: 30 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} className="rounded-3xl border border-border bg-card p-7 sm:p-9">
            <p className="mb-5 text-sm font-bold text-foreground">Talvez você tenha chegado até aqui sentindo algo assim:</p>
            <div className="space-y-4">
              {frustrations.map((item) => (
                <div key={item} className="flex items-start gap-3 text-sm leading-relaxed text-foreground/60">
                  <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-next-pink/10 text-next-pink"><Check className="h-3 w-3" /></span>
                  <span>{item}</span>
                </div>
              ))}
            </div>
            <p className="mt-7 border-t border-border pt-6 text-sm leading-relaxed text-foreground/70">É justamente aí que queremos entrar: trazendo clareza antes de adicionar mais uma tarefa à sua rotina.</p>
          </motion.div>
        </div>
      </section>

      <section className="border-t border-border bg-muted/20 px-4 py-16 sm:py-24">
        <div className="mx-auto max-w-5xl">
          <motion.div initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mb-12 max-w-3xl">
            <p className="mb-4 text-xs font-bold uppercase tracking-widest text-next-pink">O que fazemos diferente</p>
            <h2 className="text-3xl font-black leading-tight sm:text-5xl">Marketing, tecnologia e operação fazem parte do mesmo negócio.</h2>
          </motion.div>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {principles.map((item, index) => (
              <motion.div key={item.title} initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: index * 0.08 }} className="rounded-2xl border border-border bg-card p-8 transition-all hover:border-next-pink/30">
                <div className="mb-5 h-1 w-8 rounded-full bg-next-pink" />
                <h3 className="mb-3 text-xl font-bold">{item.title}</h3>
                <p className="leading-relaxed text-foreground/60">{item.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-border px-4 py-16 sm:py-24">
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-10 lg:grid-cols-[1.2fr_.8fr] lg:items-center">
          <motion.div initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.28em] text-next-cyan">Quando cada frente trabalha isolada</p>
            <h2 className="mb-6 text-2xl font-black leading-tight sm:text-4xl">Fazer mais não adianta quando marketing, atendimento e operação não se conectam.</h2>
            <div className="space-y-4 text-base leading-relaxed text-foreground/60">
              <p>Post, anúncio, vídeo, CRM, WhatsApp, planilha, sistema. A empresa adiciona ferramentas e fornecedores, mas continua dependendo de processos manuais e decisões soltas.</p>
              <p>O problema nem sempre é falta de ação. Muitas vezes é falta de prioridade, integração e direção.</p>
              <p>É aí que a Next entra: organiza o cenário e conecta marketing digital e tráfego pago, audiovisual, design, IA, automações e sistemas em torno do que precisa gerar resultado.</p>
            </div>
          </motion.div>
          <motion.div initial={{ opacity: 0, scale: 0.96 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} className="rounded-3xl border border-next-pink/20 bg-gradient-to-br from-next-pink/10 via-card to-next-cyan/5 p-8">
            <p className="mb-3 text-xs font-bold uppercase tracking-widest text-next-pink">O que precisa mudar</p>
            <p className="text-2xl font-black leading-tight">Sua empresa precisa de menos ações soltas e mais soluções que conversem entre si.</p>
            <p className="mt-4 text-sm leading-relaxed text-foreground/55">Mais clareza sobre o que fazer, por que fazer e qual resultado cada frente precisa entregar.</p>
          </motion.div>
        </div>
      </section>

      <section className="border-t border-border px-4 py-20 text-center sm:py-28">
        <motion.div initial={{ opacity: 0, scale: 0.94 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} className="mx-auto max-w-3xl">
          <p className="mb-5 text-[10px] font-bold uppercase tracking-[0.28em] text-next-pink">Agora queremos entender a sua história</p>
          <h2 className="mb-5 text-3xl font-black leading-tight sm:text-5xl">Qual parte do seu negócio mais precisa avançar agora?</h2>
          <p className="mx-auto mb-9 max-w-2xl text-base leading-relaxed text-foreground/55">Conte um pouco sobre o seu momento. A gente organiza o cenário e ajuda a identificar o próximo passo mais coerente.</p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/quiz" className="inline-flex items-center justify-center gap-2 rounded-full bg-next-pink px-8 py-4 font-semibold text-white shadow-lg shadow-next-pink/30 transition-all hover:scale-105 hover:bg-next-pink/90">Encontrar meu próximo passo <ArrowRight className="h-4 w-4" /></Link>
            <Link to="/produtos" className="inline-flex items-center justify-center rounded-full border border-border bg-card px-8 py-4 font-semibold text-foreground transition-colors hover:border-foreground/20">Ver preços e soluções</Link>
          </div>
        </motion.div>
      </section>
    </div>
  );
}
