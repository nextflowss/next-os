import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowLeft, Check } from "lucide-react";
import { base44 } from "@/api/base44Client";
import NextLogo from "../components/NextLogo";

const questions = [
  {
    id: "nome",
    label: "Qual é o seu nome?",
    type: "text",
    placeholder: "Seu nome completo",
    required: true,
  },
  {
    id: "email",
    label: "Qual é o seu melhor e-mail?",
    type: "email",
    placeholder: "seu@email.com",
    required: true,
  },
  {
    id: "telefone_whatsapp",
    label: "Qual seu número de telefone / WhatsApp?",
    type: "tel",
    placeholder: "(99) 99999-9999",
    required: true,
  },
  {
    id: "instagram",
    label: "Qual o Instagram da sua marca/empresa?",
    type: "text",
    placeholder: "@suamarca",
    required: false,
  },
  {
    id: "site",
    label: "Qual o link do site da sua marca/empresa?",
    type: "text",
    placeholder: "www.suamarca.com.br ou 'ainda não tenho site'",
    required: false,
  },
  {
    id: "investe_em_marketing",
    label: "Você já investe em marketing para a sua marca/empresa?",
    type: "radio",
    options: [
      "Ainda não",
      "Sim, de R$500 a R$2.000 / mês",
      "Sim, de R$2.000 a R$5.000 / mês",
      "Sim, de R$5.000 a R$10.000 / mês",
      "Sim, acima de R$10.000 / mês",
    ],
    required: true,
  },
  {
    id: "faturamento_mensal",
    label: "Qual o faturamento mensal da sua marca/empresa atualmente?",
    type: "radio",
    options: [
      "Até R$10.000",
      "Entre R$10.000 a R$50.000",
      "Entre R$50.000 a R$100.000",
      "Entre R$100.000 a R$500.000",
      "Acima de R$500.000",
    ],
    required: true,
  },
];

export default function Quiz() {
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  const current = questions[step];
  const total = questions.length;
  const progress = ((step) / total) * 100;

  const updateAnswer = (value) => {
    setAnswers(prev => ({ ...prev, [current.id]: value }));
    setError("");
  };

  const canNext = () => {
    if (!current.required) return true;
    const val = answers[current.id];
    return val && val.toString().trim().length > 0;
  };

  const handleNext = () => {
    if (!canNext()) { setError("Por favor, preencha este campo."); return; }
    if (step < total - 1) {
      setStep(s => s + 1);
    } else {
      handleSubmit();
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    const payload = {
      nome: answers.nome,
      email: answers.email,
      telefone_whatsapp: answers.telefone_whatsapp,
      instagram: answers.instagram || "",
      site: answers.site || "",
      investe_em_marketing: answers.investe_em_marketing,
      faturamento_mensal: answers.faturamento_mensal,
      status: "lead",
      origem: "quiz_site_next",
      origem_detalhada: "site_next_quero_saber_mais",
      duplicidade_sinalizada: false,
    };
    await base44.entities.Cliente.create(payload);
    setDone(true);
    setSubmitting(false);
  };

  if (!started) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center px-4 py-20 relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-next-pink/10 rounded-full blur-3xl" />
        </div>
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative text-center flex flex-col items-center gap-6 max-w-xl"
        >
          <NextLogo size="lg" />
          <div className="inline-flex items-center gap-2 bg-white/5 border border-white/10 rounded-full px-4 py-1.5 text-xs text-white/50 tracking-widest">
            ✦ Diagnóstico Gratuito
          </div>
          <h1 className="text-4xl sm:text-5xl font-black leading-tight">
            Descubra o melhor caminho para sua marca crescer.
          </h1>
          <p className="text-white/50 text-lg">
            Em menos de 2 minutos, nossa equipe vai entender seu negócio e entrar em contato com a solução ideal.
          </p>
          <button
            onClick={() => setStarted(true)}
            className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-10 py-5 rounded-full text-lg transition-all hover:scale-105 shadow-xl shadow-next-pink/30 mt-2"
          >
            Quero saber mais
            <ArrowRight className="w-5 h-5" />
          </button>
        </motion.div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center px-4 py-20">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center flex flex-col items-center gap-6 max-w-xl"
        >
          <div className="w-20 h-20 rounded-full bg-next-pink/15 border-2 border-next-pink flex items-center justify-center">
            <Check className="w-8 h-8 text-next-pink" />
          </div>
          <h1 className="text-4xl font-black">Informações recebidas!</h1>
          <p className="text-white/60 text-lg leading-relaxed">
            Nossa equipe analisou suas respostas e vai entrar em contato em breve pelo WhatsApp. Fique de olho!
          </p>
          <div className="flex flex-col sm:flex-row gap-4 mt-4">
            <a
              href="https://wa.me/5598991733625?text=Olá! Acabei de preencher o formulário da NEXT."
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-green-500 hover:bg-green-400 text-white font-semibold px-6 py-3 rounded-full text-sm transition-all"
            >
              Falar no WhatsApp
            </a>
            <Link to="/" className="inline-flex items-center gap-2 bg-white/8 hover:bg-white/15 text-white font-semibold px-6 py-3 rounded-full text-sm transition-all border border-white/10">
              Voltar ao site
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white flex flex-col items-center px-4 pt-12 pb-20">
      {/* Top bar */}
      <div className="w-full max-w-xl mb-10">
        <div className="flex items-center justify-between mb-4">
          <NextLogo size="sm" />
          <span className="text-white/30 text-sm font-mono">{step + 1}/{total}</span>
        </div>
        {/* Progress bar */}
        <div className="h-1 bg-white/10 rounded-full overflow-hidden">
          <motion.div
            className="h-full bg-gradient-to-r from-next-pink to-next-cyan rounded-full"
            initial={false}
            animate={{ width: `${progress + (100 / total)}%` }}
            transition={{ duration: 0.4 }}
          />
        </div>
      </div>

      {/* Question */}
      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ opacity: 0, x: 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -40 }}
          transition={{ duration: 0.25 }}
          className="w-full max-w-xl"
        >
          <h2 className="text-2xl sm:text-3xl font-black mb-8 leading-snug">{current.label}</h2>

          {current.type === "radio" ? (
            <div className="flex flex-col gap-3">
              {current.options.map(opt => (
                <button
                  key={opt}
                  onClick={() => updateAnswer(opt)}
                  className={`text-left px-5 py-4 rounded-xl border text-base transition-all ${
                    answers[current.id] === opt
                      ? "border-next-pink bg-next-pink/10 text-white font-semibold"
                      : "border-white/10 bg-white/[0.03] text-white/70 hover:border-white/20 hover:text-white"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${answers[current.id] === opt ? "border-next-pink bg-next-pink" : "border-white/30"}`}>
                      {answers[current.id] === opt && <Check className="w-3 h-3 text-white" />}
                    </div>
                    {opt}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div>
              <input
                type={current.type}
                value={answers[current.id] || ""}
                onChange={e => updateAnswer(e.target.value)}
                placeholder={current.placeholder}
                onKeyDown={e => e.key === "Enter" && handleNext()}
                className="w-full bg-white/[0.04] border border-white/10 rounded-xl px-5 py-4 text-white text-lg placeholder-white/30 focus:outline-none focus:border-next-pink/50 transition-colors"
              />
            </div>
          )}

          {error && <p className="text-next-pink text-sm mt-3">{error}</p>}
        </motion.div>
      </AnimatePresence>

      {/* Navigation */}
      <div className="w-full max-w-xl flex items-center gap-4 mt-10">
        {step > 0 && (
          <button
            onClick={() => setStep(s => s - 1)}
            className="flex items-center gap-2 text-white/40 hover:text-white text-sm transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Anterior
          </button>
        )}
        <div className="flex-1" />
        <button
          onClick={handleNext}
          disabled={submitting}
          className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-8 py-4 rounded-full text-base transition-all hover:scale-105 shadow-lg shadow-next-pink/20 disabled:opacity-50"
        >
          {submitting ? "Enviando..." : step === total - 1 ? "Enviar" : "Próxima"}
          {!submitting && <ArrowRight className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}