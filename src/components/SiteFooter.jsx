import { Link } from "react-router-dom";
import { Instagram, MessageCircle } from "lucide-react";
import NextLogo from "./NextLogo";

export default function SiteFooter() {
  return (
    <footer className="bg-black border-t border-white/10 py-16 px-4">
      <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-12">
        <div className="flex flex-col gap-4">
          <NextLogo size="sm" />
          <p className="text-white/50 text-sm leading-relaxed max-w-xs">
            Estratégia, tráfego e comunicação para marcas que querem crescer de verdade.
          </p>
        </div>

        <div>
          <p className="text-white/30 text-xs uppercase tracking-widest mb-4">Menu</p>
          <div className="flex flex-col gap-2">
            {[
              { label: "Início", to: "/" },
              { label: "Sobre", to: "/sobre" },
              { label: "Clientes", to: "/clientes" },
              { label: "Trabalhos", to: "/trabalhos" },
              { label: "Produtos", to: "/produtos" },
              { label: "Contato", to: "/contato" },
            ].map(({ label, to }) => (
              <Link key={to} to={to} className="text-white/60 hover:text-white text-sm transition-colors">
                {label}
              </Link>
            ))}
          </div>
        </div>

        <div>
          <p className="text-white/30 text-xs uppercase tracking-widest mb-4">Contato</p>
          <div className="flex flex-col gap-3">
            <a
              href="https://instagram.com/nextflowss"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-white/60 hover:text-next-pink text-sm transition-colors"
            >
              <Instagram className="w-4 h-4" />
              @nextflowss
            </a>
            <a
              href="https://wa.me/5598991733625"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-white/60 hover:text-green-400 text-sm transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              +55 98 99173-3625
            </a>
            <Link to="/login" className="text-white/40 hover:text-white/60 text-sm transition-colors mt-2">
              → Login interno
            </Link>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto mt-12 pt-6 border-t border-white/5 flex items-center justify-between">
        <p className="text-white/20 text-xs">© 2025 NEXT Agência. Todos os direitos reservados.</p>
        <p className="text-white/20 text-xs">Feito com estratégia.</p>
      </div>
    </footer>
  );
}