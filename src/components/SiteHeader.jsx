import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, X, MessageCircle, LogIn } from "lucide-react";
import NextLogo from "./NextLogo";

const navLinks = [
  { label: "Início", to: "/" },
  { label: "Sobre", to: "/sobre" },
  { label: "Clientes", to: "/clientes" },
  { label: "Trabalhos", to: "/trabalhos" },
  { label: "Produtos", to: "/produtos" },
  { label: "Contato", to: "/contato" },
];

const WA_NUMBER = "5598991733625";

export default function SiteHeader() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-black/90 backdrop-blur-md border-b border-white/5">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
        <Link to="/" onClick={() => setOpen(false)}>
          <NextLogo size="sm" />
        </Link>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-8">
          {navLinks.map(({ label, to }) => (
            <Link
              key={to}
              to={to}
              className={`text-sm font-medium transition-colors ${
                pathname === to ? "text-next-pink" : "text-white/70 hover:text-white"
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>

        {/* Desktop actions */}
        <div className="hidden md:flex items-center gap-3">
          <a
            href={`https://wa.me/${WA_NUMBER}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-sm text-white/70 hover:text-green-400 transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            WhatsApp
          </a>
          <Link
            to="/login"
            className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white text-sm font-medium px-4 py-2 rounded-full transition-all"
          >
            <LogIn className="w-4 h-4" />
            Login
          </Link>
        </div>

        {/* Mobile burger */}
        <button className="md:hidden text-white" onClick={() => setOpen(!open)}>
          {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Mobile menu */}
      {open && (
        <div className="md:hidden bg-black border-t border-white/10 px-4 py-6 flex flex-col gap-4">
          {navLinks.map(({ label, to }) => (
            <Link
              key={to}
              to={to}
              onClick={() => setOpen(false)}
              className={`text-base font-medium ${pathname === to ? "text-next-pink" : "text-white/80"}`}
            >
              {label}
            </Link>
          ))}
          <div className="flex flex-col gap-3 pt-4 border-t border-white/10">
            <a
              href={`https://wa.me/${WA_NUMBER}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-green-400 text-sm font-medium"
            >
              <MessageCircle className="w-4 h-4" />
              Falar no WhatsApp
            </a>
            <Link
              to="/login"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 text-white/70 text-sm"
            >
              <LogIn className="w-4 h-4" />
              Login para funcionários
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}