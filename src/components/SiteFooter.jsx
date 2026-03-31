import { Link } from "react-router-dom";
import { Instagram, MessageCircle, ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import NextLogo from "./NextLogo";

const NAV = [
  { label: "Início", to: "/" },
  { label: "Sobre", to: "/sobre" },
  { label: "Trabalhos", to: "/trabalhos" },
  { label: "Produtos", to: "/produtos" },
  { label: "Contato", to: "/contato" },
];

export default function SiteFooter() {
  return (
    <footer className="relative bg-black border-t border-white/[0.07] overflow-hidden">
      {/* Ambient glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[300px] bg-next-pink/6 rounded-full blur-[100px] pointer-events-none" />

      {/* Main content */}
      <div className="relative max-w-6xl mx-auto px-6 py-20 grid grid-cols-1 md:grid-cols-3 gap-14 md:gap-10">

        {/* Brand */}
        <div className="flex flex-col gap-5 items-start">
          <div className="-ml-1">
            <NextLogo size="xl" />
          </div>
          <p className="text-white/35 text-sm leading-relaxed max-w-xs">
            Estratégia, tráfego e comunicação para marcas que querem crescer de verdade — e não apenas aparecer.
          </p>
          <a
            href="https://wa.me/5598991733625"
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex items-center gap-2 bg-next-pink/10 hover:bg-next-pink/20 border border-next-pink/20 hover:border-next-pink/40 text-next-pink font-semibold text-sm px-5 py-2.5 rounded-full transition-all w-fit"
          >
            <MessageCircle className="w-4 h-4" />
            Fale no WhatsApp
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
          </a>
        </div>

        {/* Navigation */}
        <div className="flex flex-col gap-2">
          <p className="text-white/20 text-[10px] font-bold uppercase tracking-[0.25em] mb-4">Navegação</p>
          {NAV.map(({ label, to }) => (
            <Link
              key={to}
              to={to}
              className="text-white/45 hover:text-white text-sm transition-colors py-0.5 hover:translate-x-1 inline-block transition-transform duration-200"
            >
              {label}
            </Link>
          ))}
        </div>

        {/* Contact & social */}
        <div className="flex flex-col gap-4">
          <p className="text-white/20 text-[10px] font-bold uppercase tracking-[0.25em] mb-0">Redes & Contato</p>

          <a
            href="https://instagram.com/nextflowss"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 text-white/45 hover:text-next-pink text-sm transition-colors group"
          >
            <div className="w-8 h-8 rounded-xl bg-white/[0.04] border border-white/[0.07] group-hover:border-next-pink/30 flex items-center justify-center transition-colors">
              <Instagram className="w-3.5 h-3.5" />
            </div>
            @nextflowss
          </a>

          <a
            href="https://wa.me/5598991733625"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 text-white/45 hover:text-green-400 text-sm transition-colors group"
          >
            <div className="w-8 h-8 rounded-xl bg-white/[0.04] border border-white/[0.07] group-hover:border-green-400/30 flex items-center justify-center transition-colors">
              <MessageCircle className="w-3.5 h-3.5" />
            </div>
            +55 98 99173-3625
          </a>

          <div className="mt-4 pt-4 border-t border-white/[0.06]">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-white/20 text-xs leading-relaxed">
                "Crescimento é estratégia.<br />
                Aparecer é consequência."
              </p>
              <Link
                to="/login"
                className="text-white/20 hover:text-white/50 text-xs transition-colors whitespace-nowrap flex-shrink-0"
              >
                Área interna →
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom bar */}
      <div className="relative border-t border-white/[0.05] px-6 py-5 max-w-6xl mx-auto">
        <p className="text-white/15 text-xs">© 2025 NEXT Agência. Todos os direitos reservados.</p>
      </div>
    </footer>
  );
}