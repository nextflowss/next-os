import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, Check } from "lucide-react";

const principles = [
  { title: "Estratégia antes da execução", desc: "Antes de produzir, entendemos o negócio, o momento da marca e o que precisa acontecer depois da comunicação." },
  { title: "Clareza para vender valor", desc: "Sua empresa pode entregar muito bem e ainda assim parecer igual às outras. Nosso trabalho é tornar esse valor visível e fácil de entender." },
  { title: "Execução conectada", desc: "Conteúdo, tráfego e posicionamento precisam conversar entre si. Quando cada frente trabalha isolada, o marketing perde força." },
  { title: "Parceria próxima", desc: "A gente não quer ser só quem recebe uma demanda. Queremos entender o cenário, questionar quando necessário e construir junto." },
];

const frustrations = [
  "Você investe, mas não consegue enxergar o que realmente está funcionando.",
  "Sua comunicação não mostra a qualidade que existe por trás do seu negócio.",
  "Cada fornecedor faz uma parte e ninguém olha para o todo.",
  "Você sente que precisa crescer no digital, mas não sabe qual deveria ser o próximo passo.",
];

export default function Sobre() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <section className="relative overflow-hidden px-4 py-20 sm:py-28">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-next-pink/10 via-transparent to-next-cyan/5" />
        <div className="relative mx-auto max-w-5xl">
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
            <p className="mb-6 text-xs font-bold uppercase tracking-widest text-next-pink">Sobre nós</p>
            <h1 className="mb-8 max-w-4xl text-5xl font-black leading-[0.98] sm:text-7xl">
              A Next nasceu de uma pergunta simples:
              <span className="mt-3 block bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">por que tanto marketing parece não levar a lugar nenhum?</span>
            </h1>
            <p className="max-w-3xl text-lg leading-relaxed text-foreground/60 sm:text-xl">
              Vimos empresas boas produzindo conteúdo, impulsionando posts e contratando serviços diferentes sem conseguir transformar tudo isso em uma direção clara. A Next nasceu para conectar essas pontas.
            </p>
          </motion.div>
        </div>
      </section>

      <section className="border-t border-border px-4 py-16 sm:py-24">
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-12 lg:grid-cols-2 lg:gap-16">
          <motion.div initial={{ opacity: 0, x: -30 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }}>
            <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.28em] text-next-cyan">A dor que deu origem à Next</p>
            <h2 className="mb-6 text-3xl font-black leading-tight sm:text-4xl">Marketing não deveria deixar o empresário mais confuso.</h2>
            <div className="space-y-4 text-base leading-relaxed text-foreground/60">
              <p>Quando cada ação acontece sem um objetivo comum, a empresa até se movimenta no digital — mas fica difícil saber se está avançando.</p>
              <p>Foi daí que surgiu nossa forma de trabalhar: entender primeiro o negócio e depois decidir o que realmente precisa ser comunicado, produzido e anunciado.</p>
              <p>Não começamos pelo post. Não começamos pelo anúncio. Começamos pelo problema que precisa ser resolvido.</p>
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
            <h2 className="text-3xl font-black leading-tight sm:text-5xl">A gente olha para o marketing como parte do negócio — não como uma vitrine separada.</h2>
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
            <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.28em] text-next-cyan">Nossa história continua com cada cliente</p>
            <h2 className="mb-6 text-3xl font-black leading-tight sm:text-4xl">A Next cresceu aprendendo a transformar complexidade em próximos passos claros.</h2>
            <div className="space-y-4 text-base leading-relaxed text-foreground/60">
              <p>Ao longo do caminho, fomos reunindo produção audiovisual, estratégia, mídia e tecnologia em uma operação cada vez mais integrada.</p>
              <p>Isso não significa fazer tudo para todo mundo. Significa conseguir olhar para diferentes problemas e montar a combinação certa de solução para cada momento.</p>
              <p>É por isso que hoje trabalhamos com planos recorrentes, produções One-Demand e projetos fechados. O formato muda. A lógica continua a mesma: entender, organizar, executar e evoluir.</p>
            </div>
          </motion.div>
          <motion.div initial={{ opacity: 0, scale: 0.96 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} className="rounded-3xl border border-next-pink/20 bg-gradient-to-br from-next-pink/10 via-card to-next-cyan/5 p-8">
            <p className="mb-3 text-xs font-bold uppercase tracking-widest text-next-pink">No fim, é simples</p>
            <p className="text-2xl font-black leading-tight">Queremos que o seu cliente entenda por que sua empresa merece ser escolhida.</p>
            <p className="mt-4 text-sm leading-relaxed text-foreground/55">E que você tenha mais clareza sobre o papel do marketing no crescimento do negócio.</p>
          </motion.div>
        </div>
      </section>

      <section className="border-t border-border px-4 py-20 text-center sm:py-28">
        <motion.div initial={{ opacity: 0, scale: 0.94 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} className="mx-auto max-w-3xl">
          <p className="mb-5 text-[10px] font-bold uppercase tracking-[0.28em] text-next-pink">Agora queremos entender a sua história</p>
          <h2 className="mb-5 text-3xl font-black leading-tight sm:text-5xl">Qual parte do seu marketing hoje mais precisa de direção?</h2>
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
