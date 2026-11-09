import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { LogIn, Menu, MessageCircle, X } from "lucide-react";
import NextLogo from "./NextLogo";

const navLinks = [
  { label: "Início", to: "/" },
  { label: "Sobre nós", to: "/sobre" },
  { label: "Clientes", to: "/clientes" },
  { label: "Cases", to: "/trabalhos" },
  { label: "Preços", to: "/produtos" },
  { label: "Contato", to: "/contato" },
];

const WA_NUMBER = "5598991733625";

export default function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  return (
    <header className="site-fixed-header fixed left-0 right-0 top-0 z-50 border-b border-border bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
        <Link to="/" onClick={() => setOpen(false)}>
          <NextLogo size="header" />
        </Link>

        <nav className="hidden items-center gap-8 lg:flex">
          {navLinks.map(({ label, to }) => (
            <Link
              key={to}
              to={to}
              className={`text-sm font-medium transition-colors ${
                pathname === to ? "text-next-pink" : "text-foreground/70 hover:text-foreground"
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-4 lg:flex">
          <a
            href={`https://wa.me/${WA_NUMBER}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-sm text-foreground/70 transition-colors hover:text-green-500"
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp
          </a>

          <Link
            to="/entrar"
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-medium text-foreground/80 transition-colors hover:text-foreground"
          >
            <LogIn className="h-4 w-4" />
            Entrar
          </Link>
        </div>

        <button className="text-foreground lg:hidden" onClick={() => setOpen((value) => !value)}>
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {open ? (
        <div className="border-t border-border bg-background px-4 py-6 lg:hidden">
          <div className="flex flex-col gap-4">
            {navLinks.map(({ label, to }) => (
              <Link
                key={to}
                to={to}
                onClick={() => setOpen(false)}
                className={`text-base font-medium ${pathname === to ? "text-next-pink" : "text-foreground/80"}`}
              >
                {label}
              </Link>
            ))}
          </div>
          <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4">
            <a
              href={`https://wa.me/${WA_NUMBER}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-sm font-medium text-green-500"
            >
              <MessageCircle className="h-4 w-4" />
              Falar no WhatsApp
            </a>
            <Link to="/entrar" onClick={() => setOpen(false)} className="flex items-center gap-2 text-sm text-foreground/70">
              <LogIn className="h-4 w-4" />
              Entrar
            </Link>
          </div>
        </div>
      ) : null}
    </header>
  );
}