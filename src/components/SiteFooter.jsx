import { Link } from "react-router-dom";
import { ArrowRight, Instagram, MessageCircle } from "lucide-react";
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
    <footer className="relative overflow-hidden border-t border-border bg-background">
      <div className="pointer-events-none absolute left-1/2 top-0 h-[300px] w-[600px] -translate-x-1/2 rounded-full bg-next-pink/6 blur-[100px]" />

      <div className="relative mx-auto grid max-w-6xl grid-cols-1 gap-14 px-6 py-16 md:grid-cols-3 md:gap-10">
        <div className="flex flex-col items-start gap-5">
          <div className="-ml-1">
            <NextLogo size="xl" />
          </div>
          <p className="max-w-xs text-sm leading-relaxed text-foreground/50">
            Estratégia, tráfego e comunicação para marcas que querem crescer de verdade — e não apenas aparecer.
          </p>
          <a
            href="https://wa.me/5598991733625"
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex w-fit items-center gap-2 rounded-full border border-next-pink/20 bg-next-pink/10 px-5 py-2.5 text-sm font-semibold text-next-pink transition-all hover:border-next-pink/40 hover:bg-next-pink/20"
          >
            <MessageCircle className="h-4 w-4" />
            Fale no WhatsApp
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
          </a>
        </div>

        <div className="flex flex-col gap-2">
          <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.25em] text-foreground/30">Navegação</p>
          {NAV.map(({ label, to }) => (
            <Link
              key={to}
              to={to}
              className="inline-block py-0.5 text-sm text-foreground/60 transition-all duration-200 hover:translate-x-1 hover:text-foreground"
            >
              {label}
            </Link>
          ))}
        </div>

        <div className="flex flex-col gap-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-foreground/30">Contato</p>
          <a href="https://wa.me/5598991733625" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-foreground/60 hover:text-foreground">
            <MessageCircle className="h-4 w-4 text-green-500" />
            WhatsApp
          </a>
          <a href="https://instagram.com" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm text-foreground/60 hover:text-foreground">
            <Instagram className="h-4 w-4 text-next-pink" />
            Instagram
          </a>
          <p className="pt-4 text-sm text-foreground/45">© 2026 Next Agência. Todos os direitos reservados.</p>
        </div>
      </div>
    </footer>
  );
}
