// @ts-nocheck
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { RoteiroIAChat } from "./RoteiroIAChat";
import { getConversaById } from "./conversaIAService";
import { atualizarPeca } from "@/commands/producao/peca.commands";
import { unwrapCommandResult } from "@/services/core/command-result";

export function RoteiroIAModal({ open, onOpenChange, peca, clienteId, cicloId, activeConversaId, clienteNome, cicloNome, cicloBriefing = "", cicloPautas = "", onRoteirosSalvos }) {
  const linkedConversationRef = useRef(peca?.roteiro_conversa_id || "");
  useEffect(() => {
    linkedConversationRef.current = peca?.roteiro_conversa_id || "";
  }, [peca?.id, peca?.roteiro_conversa_id]);
  if (!open) return null;

  const handleConversaChange = async (conversaId) => {
    if (!peca?.id || !conversaId || linkedConversationRef.current === conversaId) return;
    try {
      const conversa = await getConversaById(conversaId);
      const conversaPieceId = String(conversa?.peca_conteudo_id || "").trim();

      // Chat de ciclo/pacote não pertence a um entregável individual.
      // Só grava o vínculo quando a conversa foi criada especificamente para esta peça.
      if (conversaPieceId !== String(peca.id)) return;

      linkedConversationRef.current = conversaId;
      unwrapCommandResult(await atualizarPeca(peca.id, { roteiro_conversa_id: conversaId }));
      onRoteirosSalvos?.();
    } catch {
      linkedConversationRef.current = "";
    }
  };

  return (
    <div className="os-modal-overlay fixed inset-0 z-50 flex items-start justify-center p-2 sm:p-6">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={() => onOpenChange(false)}
      />

      {/* Panel */}
      <div className="relative z-10 mt-0 flex max-h-[calc(100dvh-1rem)] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl sm:mt-4 sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-3 sm:px-5 sm:py-4">
          <div>
            <h2 className="font-black text-foreground">🎬 Roteiro individual com IA</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Exceção do pacote · {peca?.nome_peca} {clienteNome ? `· ${clienteNome}` : ""} {cicloNome ? `· ${cicloNome}` : ""}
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
        <div className="min-h-0 flex-1 overflow-hidden p-2 sm:p-5">
          <RoteiroIAChat
            key={activeConversaId || peca?.id || "novo-roteiro"}
            clienteId={clienteId}
            cicloId={cicloId}
            pecaId={peca?.id}
            pecaNome={peca?.nome_peca}
            clienteNome={clienteNome}
            cicloNome={cicloNome}
            cicloBriefing={cicloBriefing}
            cicloPautas={cicloPautas}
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
