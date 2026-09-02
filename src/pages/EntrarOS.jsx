import { motion } from "framer-motion";
import { Link, Navigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { NEXT_OS_ICON, NEXT_OS_WORDMARK } from "@/lib/next-os-brand-assets";

export default function EntrarOS() {
  const { isAuthenticated, isLoadingAuth, authChecked } = useAuth();

  const handleLogin = () => {
    base44.auth.redirectToLogin("/os");
  };

  if (isAuthenticated) return <Navigate to="/os" replace />;

  if (isLoadingAuth || !authChecked) {
    return (
      <main className="os-login-shell flex min-h-[100dvh] items-center justify-center bg-[#050505] px-5 text-white">
        <div className="text-center">
          <img src={NEXT_OS_WORDMARK} alt="Next OS" className="mx-auto h-8 w-auto" />
          <div className="mx-auto mt-6 h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-next-pink" />
          <p className="mt-4 text-xs text-white/35">Verificando sua sessão...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="os-login-shell relative min-h-[100dvh] overflow-hidden bg-[#050505] px-5 text-white sm:px-8">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(236,36,187,.15),transparent_28%),radial-gradient(circle_at_80%_70%,rgba(34,211,238,.08),transparent_28%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      <div className="pointer-events-none absolute left-1/2 top-[42%] h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[.035]" />
      <div className="pointer-events-none absolute left-1/2 top-[42%] h-[560px] w-[560px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[.02]" />

      <div className="relative mx-auto flex min-h-[100dvh] w-full max-w-6xl flex-col">
        <header className="flex h-20 items-center justify-between sm:h-24">
          <img src={NEXT_OS_WORDMARK} alt="Next OS" className="h-7 w-auto sm:h-8" />
          <span className="rounded-full border border-white/8 bg-white/[.025] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[.16em] text-white/38">Ambiente seguro</span>
        </header>

        <section className="flex flex-1 items-center justify-center py-8 sm:py-12">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: "easeOut" }}
            className="grid w-full items-center gap-12 lg:grid-cols-[1fr_460px] lg:gap-20"
          >
            <div className="mx-auto max-w-xl text-center lg:mx-0 lg:text-left">
              <div className="relative mx-auto mb-7 flex h-20 w-20 items-center justify-center lg:mx-0 sm:h-24 sm:w-24">
                <div className="absolute inset-0 rounded-full bg-next-pink/20 blur-2xl" />
                <img src={NEXT_OS_ICON} alt="Símbolo Next OS" className="relative h-full w-full object-contain" />
              </div>
              <p className="text-[10px] font-black uppercase tracking-[.24em] text-next-cyan sm:text-[11px]">Seu espaço de operação</p>
              <h1 className="mt-4 text-4xl font-black leading-[.95] tracking-[-.05em] sm:text-6xl">Entre no sistema que organiza o trabalho de verdade</h1>
              <p className="mx-auto mt-5 max-w-lg text-sm leading-7 text-white/44 lg:mx-0 sm:text-base">Clientes, contratos, projetos, produção, financeiro e IA conectados em um único fluxo.</p>

              <div className="mt-7 hidden max-w-lg grid-cols-3 gap-2 lg:grid">
                {[
                  { Icon: Sparkles, label: "IA aplicada" },
                  { Icon: ShieldCheck, label: "Acesso seguro" },
                  { Icon: LockKeyhole, label: "Ambiente restrito" },
                ].map(({ Icon, label }) => (
                  <div key={label} className="rounded-2xl border border-white/8 bg-white/[.02] p-3 text-left">
                    <Icon className="h-4 w-4 text-next-pink" />
                    <p className="mt-2 text-[11px] font-bold text-white/62">{label}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-md">
              <div className="pointer-events-none absolute -inset-8 rounded-[3rem] bg-next-pink/[.055] blur-3xl" />
              <div className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-[#0a0a0a]/95 p-6 shadow-[0_35px_120px_rgba(0,0,0,.55)] backdrop-blur-xl sm:p-8">
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-next-pink/70 to-transparent" />

                <div className="flex items-start justify-between gap-5">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-[.2em] text-next-pink">Acesso seguro</p>
                    <h2 className="mt-2 text-2xl font-black tracking-tight">Bem-vindo de volta</h2>
                  </div>
                  <div className="rounded-2xl border border-next-cyan/15 bg-next-cyan/[.045] p-2.5 text-next-cyan">
                    <LockKeyhole className="h-5 w-5" />
                  </div>
                </div>

                <p className="mt-4 text-sm leading-6 text-white/40">Use sua conta autorizada para acessar o ambiente da sua operação.</p>

                <button
                  type="button"
                  onClick={handleLogin}
                  className="group mt-7 flex w-full items-center justify-center gap-2 rounded-2xl bg-white px-5 py-4 text-sm font-black text-black shadow-[0_18px_55px_rgba(255,255,255,.08)] transition duration-300 hover:-translate-y-0.5 hover:bg-white/92"
                >
                  Entrar
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </button>

                <div className="mt-5 flex items-center gap-2 rounded-xl border border-white/7 bg-white/[.018] px-3 py-2.5 text-[11px] leading-5 text-white/30">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-next-cyan/70" />
                  Acesso restrito a pessoas autorizadas pela sua empresa.
                </div>
              </div>

              <Link to="/next-os" className="mx-auto mt-5 flex w-fit items-center gap-2 text-xs text-white/28 transition hover:text-white/65">
                <ArrowLeft className="h-3.5 w-3.5" />
                Conhecer o Next OS
              </Link>
            </div>
          </motion.div>
        </section>

        <footer className="flex min-h-16 items-center justify-center border-t border-white/[.05] text-center text-[10px] uppercase tracking-[.16em] text-white/18 sm:min-h-20">
          Um produto NEXT
        </footer>
      </div>
    </main>
  );
}
