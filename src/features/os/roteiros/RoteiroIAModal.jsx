// @ts-nocheck
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { RoteiroIAChat } from "./RoteiroIAChat";
import { atualizarPeca } from "@/commands/producao/peca.commands";
import { unwrapCommandResult } from "@/services/core/command-result";

export function RoteiroIAModal({ open, onOpenChange, peca, clienteId, cicloId, activeConversaId, clienteNome, cicloNome, onRoteirosSalvos }) {
  const linkedConversationRef = useRef(peca?.roteiro_conversa_id || "");
  useEffect(() => {
    linkedConversationRef.current = peca?.roteiro_conversa_id || "";
  }, [peca?.id, peca?.roteiro_conversa_id]);
  if (!open) return null;

  const handleConversaChange = async (conversaId) => {
    if (!peca?.id || !conversaId || linkedConversationRef.current === conversaId) return;
    linkedConversationRef.current = conversaId;
    try {
      unwrapCommandResult(await atualizarPeca(peca.id, { roteiro_conversa_id: conversaId }));
      onRoteirosSalvos?.();
    } catch {
      linkedConversationRef.current = "";
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 flex items-start justify-center p-4 sm:p-6">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={() => onOpenChange(false)}
      />

      {/* Panel */}
      <div className="relative z-10 w-full max-w-6xl mt-4 rounded-2xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)]">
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
            key={activeConversaId || peca?.id || "novo-roteiro"}
            clienteId={clienteId}
            cicloId={cicloId}
            pecaId={peca?.id}
            pecaNome={peca?.nome_peca}
            clienteNome={clienteNome}
            cicloNome={cicloNome}
            canal={peca?.canal}
            tipoPeca={peca?.tipo_de_peca}
            produto={peca?.produto}
            activeConversaId={activeConversaId}
            onRoteirosSalvos={onRoteirosSalvos}
            onConversaChange={(id) => void handleConversaChange(id)}
          />
        </div>
      </div>
    </div>
  );
}
