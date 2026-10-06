import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowLeft, Check } from "lucide-react";
import { publicLeadService } from "@/services/clientes/public-lead.service";
import NextLogo from "../components/NextLogo";

const questions = [
{
  id: "necessidade_principal",
  label: "O que você precisa resolver agora?",
  type: "radio",
  options: [
  "Marketing digital e tráfego pago",
  "Conteúdo, audiovisual, foto, vídeo ou drone",
  "Agente de IA, bot ou automação no WhatsApp",
  "Site, landing page, sistema ou aplicativo",
  "Implantação de sistema, consultoria ou treinamento",
  "Logotipo, identidade visual ou design",
  "Ainda não sei — quero orientação"],
  required: true
},
{
  id: "nome",
  label: "Qual é o seu nome?",
  type: "text",
  placeholder: "Seu nome completo",
  required: true
},
{
  id: "email",
  label: "Qual é o seu melhor e-mail?",
  type: "email",
  placeholder: "seu@email.com",
  required: true
},
{
  id: "telefone_whatsapp",
  label: "Qual seu número de telefone / WhatsApp?",
  type: "tel",
  placeholder: "(99) 99999-9999",
  required: true
},
{
  id: "instagram",
  label: "Qual o Instagram da sua marca/empresa?",
  type: "text",
  placeholder: "@suamarca",
  required: false
},
{
  id: "site",
  label: "Qual o link do site da sua marca/empresa?",
  type: "text",
  placeholder: "www.suamarca.com.br ou 'ainda não tenho site'",
  required: false
},
{
  id: "investe_em_marketing",
  label: "Hoje sua empresa investe em marketing digital ou mídia paga?",
  type: "radio",
  options: [
  "Ainda não",
  "Sim, de R$500 a R$2.000 / mês",
  "Sim, de R$2.000 a R$5.000 / mês",
  "Sim, de R$5.000 a R$10.000 / mês",
  "Sim, acima de R$10.000 / mês"],
  required: true,
  when: (answers) => [
    "Marketing digital e tráfego pago",
    "Conteúdo, audiovisual, foto, vídeo ou drone",
  ].includes(answers.necessidade_principal)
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
  "Acima de R$500.000"],

  required: true
}];

/** @typedef {Partial<Record<"necessidade_principal" | "nome" | "email" | "telefone_whatsapp" | "instagram" | "site" | "investe_em_marketing" | "faturamento_mensal", string>>} QuizAnswers */

export default function Quiz() {
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState(/** @type {QuizAnswers} */ ({}));
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  const activeQuestions = questions.filter((question) => !question.when || question.when(answers));
  const current = activeQuestions[step];
  const total = activeQuestions.length;
  const progress = step / total * 100;

  const updateAnswer = (value) => {
    setAnswers((prev) => ({ ...prev, [current.id]: value }));
    setError("");
  };

  const canNext = () => {
    if (!current.required) return true;
    const val = answers[current.id];
    return val && val.toString().trim().length > 0;
  };

  const handleNext = () => {
    if (submitting) return;
    if (!canNext()) {setError("Por favor, preencha este campo.");return;}
    if (step < total - 1) {
      setStep((s) => s + 1);
    } else {
      handleSubmit();
    }
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError("");
    const payload = {
      necessidade_principal: answers.necessidade_principal,
      nome: answers.nome,
      email: answers.email,
      telefone_whatsapp: answers.telefone_whatsapp,
      instagram: answers.instagram || "",
      site: answers.site || "",
      investe_em_marketing: answers.investe_em_marketing || "",
      faturamento_mensal: answers.faturamento_mensal,
    };
    try {
      await publicLeadService.capture(payload);
      setDone(true);
    } catch (submitError) {
      setError(submitError instanceof Error && submitError.message
        ? submitError.message
        : "Não foi possível enviar seus dados agora. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!started) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 py-20 relative overflow-hidden bg-background text-foreground">
        <div className="absolute inset-0 pointer-events-none">
        </div>
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative text-center flex flex-col items-center gap-6 max-w-xl">
          
          <NextLogo size="2xl" />
          

          
          <h1 className="text-4xl sm:text-5xl font-black leading-tight">
            Vamos entender o seu negócio.
          </h1>
          <p className="text-foreground/60 text-lg">
            Em poucos passos, nossa equipe identifica a estratégia certa e entra em contato com orientações claras para o seu momento.
          </p>
          <button
            onClick={() => setStarted(true)}
            className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-bold px-10 py-5 rounded-full text-lg transition-all hover:scale-105 shadow-xl shadow-next-pink/30 mt-2">
            
            Iniciar análise
            <ArrowRight className="w-5 h-5" />
          </button>
        </motion.div>
      </div>);

  }

  if (done) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 py-20 relative overflow-hidden bg-background text-foreground">
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[500px] h-[300px] bg-next-pink/8 rounded-full blur-3xl pointer-events-none" />
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="relative text-center flex flex-col items-center gap-6 max-w-md">
          <div className="w-16 h-16 rounded-full bg-next-pink/15 border-2 border-next-pink/50 flex items-center justify-center">
            <Check className="w-7 h-7 text-next-pink" />
          </div>
          <div>
            <h1 className="text-3xl font-black mb-3">Parabéns!</h1>
            <p className="text-foreground/60 text-base leading-relaxed">
              Nossa equipe vai analisar seu cenário e entrar em contato pelo WhatsApp em breve com orientações personalizadas.
            </p>
          </div>
          <a
            href={`https://wa.me/5598991733625?text=Olá! Acabei de preencher a análise da Next e quero agilizar o atendimento.`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-3 bg-green-500 hover:bg-green-400 text-white font-bold px-10 py-4 rounded-full text-base transition-all hover:scale-105 shadow-xl shadow-green-500/25 w-full justify-center">
            
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" /></svg>
            Falar com um especialista
          </a>
          <Link to="/" className="text-foreground/40 hover:text-foreground/70 text-sm transition-colors">
            Voltar ao site →
          </Link>
        </motion.div>
      </div>);

  }

  return (
  <div className="min-h-screen flex flex-col items-center px-4 pt-8 pb-20 bg-background text-foreground">
      {/* Top bar */}
      <div className="w-full max-w-xl mb-10">
        <div className="flex items-center justify-between mb-4">
          
          <span className="text-foreground/50 text-sm font-semibold tabular-nums">{Math.round((step + 1) / total * 100)}%</span>
        </div>
        {/* Progress bar */}
        <div className="h-1 bg-foreground/10 rounded-full overflow-hidden">
          <motion.div
            className="h-full bg-gradient-to-r from-next-pink to-next-cyan rounded-full"
            initial={false}
            animate={{ width: `${progress + 100 / total}%` }}
            transition={{ duration: 0.4 }} />
          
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
          className="w-full max-w-xl">
          
          <h2 className="text-2xl sm:text-3xl font-black mb-8 leading-snug">{current.label}</h2>

          {current.type === "radio" ?
          <div className="flex flex-col gap-3">
              {current.options.map((opt) =>
            <button
              key={opt}
              onClick={() => updateAnswer(opt)}
              className={`text-left px-5 py-4 rounded-xl border text-base transition-all ${
              answers[current.id] === opt ?
              "border-next-pink bg-next-pink/10 text-foreground font-semibold" :
              "border-border bg-secondary text-foreground hover:border-foreground/30"}`
              }>
              
                  <div className="flex items-center gap-3">
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${answers[current.id] === opt ? "border-next-pink bg-next-pink" : "border-foreground/30"}`}>
                      {answers[current.id] === opt && <Check className="w-3 h-3 text-white" />}
                    </div>
                    {opt}
                  </div>
                </button>
            )}
            </div> :

          <div>
              <input
              type={current.type}
              value={answers[current.id] || ""}
              onChange={(e) => updateAnswer(e.target.value)}
              placeholder={current.placeholder}
              onKeyDown={(e) => e.key === "Enter" && handleNext()}
              className="w-full bg-secondary border border-border rounded-xl px-5 py-4 text-foreground text-lg placeholder:text-muted-foreground focus:outline-none focus:border-next-pink/50 transition-colors" />
            
            </div>
          }

          {error && <p role="alert" className="mt-3 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</p>}
        </motion.div>
      </AnimatePresence>

      {/* Navigation */}
      <div className="w-full max-w-xl flex items-center gap-4 mt-10">
        {step > 0 &&
        <button
          onClick={() => setStep((s) => s - 1)}
          className="flex items-center gap-2 text-foreground/40 hover:text-foreground text-sm transition-colors">
          
            <ArrowLeft className="w-4 h-4" /> Anterior
          </button>
        }
        <div className="flex-1" />
        <button
          onClick={handleNext}
          disabled={submitting}
          className="inline-flex items-center gap-2 bg-next-pink hover:bg-next-pink/90 text-white font-semibold px-8 py-4 rounded-full text-base transition-all hover:scale-105 shadow-lg shadow-next-pink/20 disabled:opacity-50">
          
          {submitting ? "Enviando..." : step === total - 1 ? "Enviar" : "Próxima"}
          {!submitting && <ArrowRight className="w-4 h-4" />}
        </button>
      </div>
    </div>);

}
