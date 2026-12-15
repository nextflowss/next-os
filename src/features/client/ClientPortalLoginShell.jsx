import { LockKeyhole } from "lucide-react";

// Presentation only. The Base44 and native portal own their distinct session flows.
export default function ClientPortalLoginShell({ logo, heading, description, children }) {
  return (
    <main className="client-portal-login relative flex min-h-[100dvh] items-start justify-center overflow-hidden bg-background px-4 pb-6 pt-[max(1.25rem,env(safe-area-inset-top))] text-foreground sm:items-center sm:p-6">
      <div className="client-portal-login-grid pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute -left-28 -top-20 h-72 w-72 rounded-full bg-next-pink/[0.12] blur-3xl" />
      <div className="pointer-events-none absolute -right-28 bottom-[-3rem] h-80 w-80 rounded-full bg-next-cyan/10 blur-3xl" />

      <section className="client-portal-login-card relative mt-[clamp(0rem,5vh,2.5rem)] w-full max-w-md overflow-hidden rounded-[1.75rem] border border-border/70 bg-card/90 p-4 shadow-2xl backdrop-blur-xl sm:mt-0 sm:p-6">
        <div className="client-portal-login-accent pointer-events-none absolute inset-x-0 top-0 h-px" />

        <div className="flex items-center justify-between gap-4">
          {logo}
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-next-pink/20 bg-next-pink/10 text-next-pink shadow-[0_8px_26px_hsl(var(--next-pink)/0.12)]">
            <LockKeyhole className="h-[18px] w-[18px]" />
          </div>
        </div>

        <div className="mt-5">
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-next-cyan">Portal do Cliente</p>
          <h1 className="mt-1.5 text-[1.65rem] font-black leading-tight tracking-[-0.04em] sm:text-3xl">{heading}</h1>
          <p className="mt-2 max-w-sm text-[13px] leading-5 text-muted-foreground sm:text-sm sm:leading-6">
            {description}
          </p>
        </div>

        {children}
      </section>
    </main>
  );
}
