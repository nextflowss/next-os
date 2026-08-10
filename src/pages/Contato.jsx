import { useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, Instagram, Loader2, MessageCircle, Sparkles } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";

export default function Contato() {
  const [form, setForm] = useState({ nome: "", email: "", mensagem: "", website: "" });
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const result = unwrapBase44FunctionResponse(
        await base44.functions.invoke("capturePublicLead", { operation: "contact", ...form }),
      );
      if (result?.sent !== true) throw new Error("A mensagem não foi confirmada.");
      setSent(true);
    } catch (error) {
      setSubmitError(error?.response?.data?.error || error?.message || "Não foi possível enviar sua mensagem agora.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-background text-foreground min-h-screen">

      {/* Hero */}
      <section className="pt-20 pb-16 px-6 sm:px-10 relative overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[400px] bg-next-pink/8 rounded-full blur-[100px] pointer-events-none" />
        <div className="max-w-5xl mx-auto relative">
          <motion.div initial={{ opacity: 0, y: 36 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
            <p className="text-next-pink text-[10px] font-bold tracking-[0.28em] uppercase mb-5 flex items-center gap-3">
              <span className="w-6 h-px bg-next-pink" />
              Contato
            </p>
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-black leading-[0.95] tracking-tight mb-5">
              Vamos conversar<br />
              <span className="bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">
                sobre o seu negócio.
              </span>
            </h1>
            <p className="text-foreground/55 text-lg max-w-lg leading-relaxed">
              Preencha o formulário ou escolha o canal de preferência. Respondemos rápido.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Grid */}
      <section className="pb-32 px-6 sm:px-10">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-5 gap-10">

          {/* Form — 3 cols */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.15, duration: 0.5 }}
            className="lg:col-span-3"
          >
            {sent ? (
              <div className="h-full bg-card border border-next-pink/20 rounded-3xl p-10 flex flex-col items-center justify-center text-center gap-5">
                <div className="w-16 h-16 rounded-full bg-next-pink/15 border-2 border-next-pink/40 flex items-center justify-center text-2xl">✓</div>
                <h3 className="text-2xl font-black">Mensagem enviada!</h3>
                <p className="text-foreground/55 max-w-xs leading-relaxed">Nossa equipe vai entrar em contato em breve pelo WhatsApp ou e-mail.</p>
                <Link
                  to="/quiz"
                  className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-7 py-3.5 rounded-full text-sm transition-all hover:scale-105"
                >
                  Encontrar minha estratégia <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="bg-card border border-border rounded-3xl p-8 sm:p-10 flex flex-col gap-6">
                <h2 className="text-xl font-black mb-1">Envie sua mensagem</h2>

                {/* Nome */}
                <div className="flex flex-col gap-2">
                  <label className="text-muted-foreground text-[10px] font-bold uppercase tracking-[0.2em]">Nome</label>
                  <input
                    type="text"
                    value={form.nome}
                    onChange={e => setForm({ ...form, nome: e.target.value })}
                    required
                    placeholder="Seu nome completo"
                    className="w-full bg-background border border-border hover:border-foreground/25 focus:border-next-pink/50 rounded-2xl px-5 py-4 text-foreground text-sm placeholder-muted-foreground focus:outline-none transition-colors"
                  />
                </div>

                {/* E-mail */}
                <div className="flex flex-col gap-2">
                  <label className="text-muted-foreground text-[10px] font-bold uppercase tracking-[0.2em]">E-mail</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={e => setForm({ ...form, email: e.target.value })}
                    required
                    placeholder="seu@email.com"
                    className="w-full bg-background border border-border hover:border-foreground/25 focus:border-next-pink/50 rounded-2xl px-5 py-4 text-foreground text-sm placeholder-muted-foreground focus:outline-none transition-colors"
                  />
                </div>

                {/* Mensagem */}
                <div className="flex flex-col gap-2">
                  <label className="text-muted-foreground text-[10px] font-bold uppercase tracking-[0.2em]">Mensagem</label>
                  <textarea
                    value={form.mensagem}
                    onChange={e => setForm({ ...form, mensagem: e.target.value })}
                    required
                    rows={5}
                    placeholder="Conta um pouco sobre o seu negócio e o que você precisa..."
                    className="w-full bg-background border border-border hover:border-foreground/25 focus:border-next-pink/50 rounded-2xl px-5 py-4 text-foreground text-sm placeholder-muted-foreground focus:outline-none transition-colors resize-none"
                  />
                </div>

                <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden"><label>Website<input type="text" tabIndex={-1} autoComplete="off" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} /></label></div>

                {submitError && <p role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">{submitError}</p>}

                <button
                  type="submit"
                  disabled={submitting}
                  className="group w-full bg-next-pink hover:bg-next-pink/90 disabled:cursor-wait disabled:opacity-60 text-white font-bold px-6 py-4 rounded-2xl transition-all hover:scale-[1.01] shadow-xl shadow-next-pink/20 flex items-center justify-center gap-2 text-sm"
                >
                  {submitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Enviando...</> : <>Enviar mensagem <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" /></>}
                </button>
              </form>
            )}
          </motion.div>

          {/* Side cards — 2 cols */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.25, duration: 0.5 }}
            className="lg:col-span-2 flex flex-col gap-4"
          >

            {/* WhatsApp */}
            <a
              href="https://wa.me/5598991733625"
              target="_blank"
              rel="noopener noreferrer"
              className="group relative flex items-center gap-5 bg-card hover:bg-green-500/8 border border-border hover:border-green-500/30 rounded-2xl p-6 transition-all"
            >
              <div className="w-12 h-12 rounded-2xl bg-green-500/10 border border-green-500/25 flex items-center justify-center flex-shrink-0">
                <MessageCircle className="w-5 h-5 text-green-500" />
              </div>
              <div className="flex-1">
                <p className="text-muted-foreground text-[10px] uppercase tracking-widest mb-0.5">WhatsApp</p>
                <p className="text-foreground font-semibold text-sm group-hover:text-green-600 transition-colors">+55 98 99173-3625</p>
                <p className="text-muted-foreground text-xs mt-0.5">Resposta rápida</p>
              </div>
              <ArrowRight className="w-4 h-4 text-foreground/20 group-hover:text-green-500 group-hover:translate-x-1 transition-all" />
            </a>

            {/* Instagram */}
            <a
              href="https://instagram.com/nextflowss"
              target="_blank"
              rel="noopener noreferrer"
              className="group relative flex items-center gap-5 bg-card hover:bg-next-pink/8 border border-border hover:border-next-pink/30 rounded-2xl p-6 transition-all"
            >
              <div className="w-12 h-12 rounded-2xl bg-next-pink/10 border border-next-pink/25 flex items-center justify-center flex-shrink-0">
                <Instagram className="w-5 h-5 text-next-pink" />
              </div>
              <div className="flex-1">
                <p className="text-muted-foreground text-[10px] uppercase tracking-widest mb-0.5">Instagram</p>
                <p className="text-foreground font-semibold text-sm group-hover:text-next-pink transition-colors">@nextflowss</p>
                <p className="text-muted-foreground text-xs mt-0.5">Nos siga e acompanhe</p>
              </div>
              <ArrowRight className="w-4 h-4 text-foreground/20 group-hover:text-next-pink group-hover:translate-x-1 transition-all" />
            </a>

            {/* Strategic CTA */}
            <div className="relative overflow-hidden rounded-2xl border border-next-pink/20 bg-gradient-to-br from-next-pink/8 via-next-purple/5 to-next-cyan/8 p-6">
              <div className="absolute top-3 right-3 opacity-20">
                <Sparkles className="w-8 h-8 text-next-pink" />
              </div>
              <p className="text-next-cyan text-[10px] font-bold uppercase tracking-[0.2em] mb-2">Atendimento estratégico</p>
              <p className="text-foreground font-bold text-base mb-2 leading-snug">Vamos entender o melhor caminho para sua marca e para você.</p>
              <p className="text-foreground/50 text-xs leading-relaxed mb-5">
                Nossa equipe analisa seu cenário e indica a direção mais coerente para o seu momento.
              </p>
              <Link
                to="/quiz"
                className="group inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-6 py-3 rounded-xl text-sm transition-all hover:scale-[1.02]"
              >
                Receber orientação inicial <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
              </Link>
            </div>

          </motion.div>
        </div>
      </section>
    </div>
  );
}