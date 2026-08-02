import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowLeft, LogIn } from "lucide-react";
import NextLogo from "../components/NextLogo";
import { base44 } from "@/api/base44Client";

export default function EntrarOS() {
  const handleLogin = () => {
    base44.auth.redirectToLogin("/os");
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 relative overflow-hidden bg-background text-foreground">
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 w-[500px] h-[300px] bg-next-pink/8 rounded-full blur-3xl" />
        <div className="absolute bottom-1/3 right-1/4 w-[300px] h-[200px] bg-next-cyan/6 rounded-full blur-3xl" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative text-center flex flex-col items-center gap-6 w-full max-w-sm">
        
        <div className="bg-card border border-border rounded-3xl p-8 w-full">
          <div className="flex justify-center mb-4">
            <NextLogo size="xl" />
          </div>
          <p className="text-muted-foreground text-sm mb-8">Acesso exclusivo Next OS</p>

          <button
            onClick={handleLogin}
            className="w-full flex items-center justify-center gap-3 bg-white hover:bg-white/90 text-black font-semibold px-6 py-4 rounded-xl transition-all hover:scale-[1.02] mb-4">
            
            <LogIn className="h-5 w-5" />
            Entrar no Next OS
          </button>

          <p className="text-muted-foreground/60 text-xs mt-4">Acesso restrito. Apenas pessoas autorizados.

          </p>
        </div>

        <Link to="/" className="flex items-center gap-2 text-foreground/40 hover:text-foreground text-sm transition-colors">
          <ArrowLeft className="w-4 h-4" />
          Voltar ao site
        </Link>
      </motion.div>
    </div>);

}
