import { useState } from "react";
import { Smartphone, X } from "lucide-react";

function isInstalledApp() {
  if (typeof window === "undefined") return false;
  const installedOnIOS = /** @type {Navigator & { standalone?: boolean }} */ (navigator).standalone === true;
  return installedOnIOS || window.matchMedia?.("(display-mode: standalone)")?.matches === true;
}

export function ClientPortalInstallTip({ compact = false }) {
  const [expanded, setExpanded] = useState(false);
  if (isInstalledApp()) return null;

  const close = () => setExpanded(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded} aria-label="Como instalar o Portal do Cliente"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border/60 bg-secondary/40 px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground">
        <Smartphone className="h-3.5 w-3.5" />
        {compact ? "Instalar" : "Adicionar à tela de início"}
      </button>
      {expanded ? (
        <div role="dialog" aria-label="Instruções para instalar o portal"
          className={compact
            ? "absolute right-0 top-full z-[500] mt-2 w-[min(19rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-3 text-left shadow-xl"
            : "mt-3 rounded-xl border border-border bg-secondary/30 p-3 text-left"}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-bold">Tenha o Portal na tela inicial</p>
            <button type="button" aria-label="Fechar instruções" onClick={close} className="rounded-md p-1 text-muted-foreground"><X className="h-3.5 w-3.5" /></button>
          </div>
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            <strong className="text-foreground">iPhone:</strong> abra este link no Safari, toque em Compartilhar e escolha Adicionar à Tela de Início.
          </p>
          <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
            <strong className="text-foreground">Android:</strong> abra no Chrome, toque em ⋮ e escolha Instalar aplicativo ou Adicionar à tela inicial.
          </p>
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            O atalho abre este portal permanente, sem login administrativo. O PIN de quatro dígitos continua protegendo o acesso.
          </p>
        </div>
      ) : null}
    </div>
  );
}
