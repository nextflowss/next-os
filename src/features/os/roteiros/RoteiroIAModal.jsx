// @ts-nocheck
import { X } from "lucide-react";
import { RoteiroIAChat } from "./RoteiroIAChat";

export function RoteiroIAModal({ open, onOpenChange, peca, clienteNome, cicloNome }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 sm:p-6">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={() => onOpenChange(false)}
      />

      {/* Panel */}
      <div className="relative z-10 w-full max-w-6xl mt-4 rounded-2xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="font-black text-foreground">🎬 Gerar Roteiro IA</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {peca?.nome_peca} {clienteNome ? `· ${clienteNome}` : ""} {cicloNome ? `· ${cicloNome}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-xl p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-hidden p-5">
          <RoteiroIAChat
            pecaId={peca?.id}
            pecaNome={peca?.nome_peca}
            clienteNome={clienteNome}
            cicloNome={cicloNome}
            canal={peca?.canal}
            tipoPeca={peca?.tipo_de_peca}
            produto={peca?.produto}
          />
        </div>
      </div>
    </div>
  );
}
