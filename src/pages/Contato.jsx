import { useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, Instagram, MessageCircle, Mail } from "lucide-react";

export default function Contato() {
  const [form, setForm] = useState({ nome: "", email: "", mensagem: "" });
  const [sent, setSent] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    setSent(true);
  };

  return (
    <div className="bg-black text-white min-h-screen">
      <section className="py-32 px-4">
        <div className="max-w-5xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} className="mb-16">
            <p className="text-next-pink text-xs font-bold tracking-widest uppercase mb-4">Contato</p>
            <h1 className="text-5xl sm:text-6xl font-black leading-tight">
              Vamos conversar<br />
              <span className="bg-gradient-to-r from-next-pink to-next-cyan bg-clip-text text-transparent">sobre o seu negócio.</span>
            </h1>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
            {/* Form */}
            <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 }}>
              {sent ? (
                <div className="bg-white/[0.03] border border-next-pink/30 rounded-3xl p-8 text-center">
                  <div className="text-5xl mb-4">✅</div>
                  <h3 className="text-2xl font-black mb-2">Mensagem enviada!</h3>
                  <p className="text-white/50 mb-6">Nossa equipe vai entrar em contato em breve.</p>
                  <Link to="/quiz" className="inline-flex items-center gap-2 bg-next-pink text-white font-semibold px-6 py-3 rounded-full text-sm">
                    Ou responda o quiz <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label className="text-white/40 text-xs uppercase tracking-widest block mb-2">Nome</label>
                    <input
                      type="text"
                      value={form.nome}
                      onChange={e => setForm({ ...form, nome: e.target.value })}
                      required
                      placeholder="Seu nome"
                      className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-next-pink/50 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="text-white/40 text-xs uppercase tracking-widest block mb-2">E-mail</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={e => setForm({ ...form, email: e.target.value })}
                      required
                      placeholder="seu@email.com"
                      className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-next-pink/50 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="text-white/40 text-xs uppercase tracking-widest block mb-2">Mensagem</label>
                    <textarea
                      value={form.mensagem}
                      onChange={e => setForm({ ...form, mensagem: e.target.value })}
                      required
                      rows={5}
                      placeholder="Conte um pouco sobre o seu negócio..."
                      className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-next-pink/50 transition-colors resize-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-6 py-4 rounded-full transition-all hover:scale-[1.02] shadow-lg shadow-next-pink/30"
                  >
                    Enviar mensagem
                  </button>
                </form>
              )}
            </motion.div>

            {/* Info */}
            <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 }} className="flex flex-col gap-6">
              <div className="bg-white/[0.03] border border-white/8 rounded-2xl p-6 flex items-center gap-4 hover:border-green-500/30 transition-all">
                <div className="w-10 h-10 bg-green-500/10 rounded-xl flex items-center justify-center">
                  <MessageCircle className="w-5 h-5 text-green-400" />
                </div>
                <div>
                  <p className="text-white/40 text-xs mb-1">WhatsApp</p>
                  <a href="https://wa.me/5598991733625" target="_blank" rel="noopener noreferrer" className="text-white font-semibold hover:text-green-400 transition-colors">
                    +55 98 99173-3625
                  </a>
                </div>
              </div>
              <div className="bg-white/[0.03] border border-white/8 rounded-2xl p-6 flex items-center gap-4 hover:border-next-pink/30 transition-all">
                <div className="w-10 h-10 bg-next-pink/10 rounded-xl flex items-center justify-center">
                  <Instagram className="w-5 h-5 text-next-pink" />
                </div>
                <div>
                  <p className="text-white/40 text-xs mb-1">Instagram</p>
                  <a href="https://instagram.com/nextflowss" target="_blank" rel="noopener noreferrer" className="text-white font-semibold hover:text-next-pink transition-colors">
                    @nextflowss
                  </a>
                </div>
              </div>

              <div className="mt-4 p-6 bg-gradient-to-br from-next-pink/10 to-next-cyan/5 border border-white/8 rounded-2xl">
                <p className="text-white/50 text-sm mb-4">Prefere responder um diagnóstico rápido?</p>
                <Link to="/quiz" className="inline-flex items-center gap-2 bg-next-pink text-white font-semibold px-6 py-3 rounded-full text-sm hover:bg-next-pink/90 transition-all">
                  Fazer o quiz <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </motion.div>
          </div>
        </div>
      </section>
    </div>
  );
}