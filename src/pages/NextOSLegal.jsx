import { Link } from "react-router-dom";
import { ArrowLeft, ExternalLink, ShieldCheck } from "lucide-react";
import { NEXT_OS_WORDMARK } from "@/lib/next-os-brand-assets";
import { NEXTOS_LEGAL_SECTIONS } from "@/lib/nextos-legal-content";

export default function NextOSLegal({ type = "privacy" }) {
  const isPrivacy = type === "privacy";
  const title = isPrivacy ? "Política de Privacidade" : "Termos de Serviço";
  const sections = NEXTOS_LEGAL_SECTIONS[type] || NEXTOS_LEGAL_SECTIONS.privacy;
  return (
    <main className="min-h-screen bg-[#050505] text-white">
      <header className="border-b border-white/10 bg-[#080808]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-5 px-5 py-5 sm:px-8">
          <Link to="/next-os" aria-label="Página inicial do Next OS"><img src={NEXT_OS_WORDMARK} alt="Next OS" className="h-8 max-w-[160px] object-contain object-left" /></Link>
          <Link to="/next-os" className="inline-flex items-center gap-2 text-sm text-white/70 hover:text-white"><ArrowLeft className="h-4 w-4" /> Voltar ao Next OS</Link>
        </div>
      </header>
      <article className="mx-auto max-w-4xl px-5 pb-20 pt-14 sm:px-8 sm:pt-20">
        <div className="inline-flex items-center gap-2 rounded-full border border-next-cyan/25 bg-next-cyan/5 px-3 py-1.5 text-xs font-semibold text-next-cyan"><ShieldCheck className="h-4 w-4" /> Next OS · Informação pública</div>
        <h1 className="mt-6 text-4xl font-black tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-4 text-sm text-white/55">Última atualização: 26 de outubro de 2026</p>
        <p className="mt-6 max-w-3xl text-base leading-8 text-white/70">Esta página descreve as condições aplicáveis à plataforma Next OS da Next Flowss, em nextflowss.com.</p>
        {isPrivacy ? <aside className="mt-8 rounded-2xl border border-next-cyan/20 bg-next-cyan/[.05] p-5 text-sm leading-7 text-white/75"><strong className="block text-white">Transparência sobre o acesso Google</strong>O Google Drive é utilizado para organizar documentos e entregáveis e o Google Agenda, quando habilitado, para compromissos da empresa. As informações obtidas das APIs do Google estão sujeitas às restrições de uso limitado (Limited Use) e não são comercializadas nem empregadas para publicidade direcionada ou treinamento de modelos gerais de IA.</aside> : null}
        <div className="mt-12 space-y-9">
          {sections.map(([heading, paragraphs]) => <section key={heading} className="border-t border-white/10 pt-7"><h2 className="text-xl font-bold tracking-tight">{heading}</h2>{paragraphs.map((paragraph) => <p key={paragraph} className="mt-4 break-words text-sm leading-8 text-white/65 sm:text-base">{paragraph}</p>)}</section>)}
        </div>
        <div className="mt-12 rounded-2xl border border-white/10 bg-white/[.035] p-6">
          <h2 className="font-bold">Contato e solicitações</h2>
          <p className="mt-2 text-sm leading-7 text-white/65">Fale com a Next Flowss e informe que sua solicitação está relacionada ao Next OS.</p>
          <Link to="/contato" className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-next-cyan underline underline-offset-4">Abrir página de contato <ExternalLink className="h-4 w-4" /></Link>
        </div>
      </article>
      <footer className="border-t border-white/10 px-5 py-7 text-center text-xs text-white/50">
        <nav className="flex flex-wrap justify-center gap-x-6 gap-y-3"><Link to="/next-os">Next OS</Link><Link to="/next-os/privacidade.html">Política de Privacidade</Link><Link to="/next-os/termos.html">Termos de Serviço</Link></nav>
      </footer>
    </main>
  );
}
