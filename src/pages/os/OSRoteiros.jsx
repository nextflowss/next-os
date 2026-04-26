// @ts-nocheck
import { Sparkles } from "lucide-react";
import { RoteiroIAChat } from "@/features/os/roteiros/RoteiroIAChat";

export default function OSRoteiros() {
  return (
    <div>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2">
            <Sparkles className="h-7 w-7 text-next-pink" />
            Assistente de Roteiros IA
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gere roteiros completos de vídeo com inteligência artificial. Para vincular a uma peça, use o botão "Gerar Roteiro IA" no board de peças.
          </p>
        </div>
      </div>

      <div className="max-w-3xl">
        {/* Oculta o cabeçalho interno do chat neste contexto */}
        <RoteiroIAChat showHeader={false} />
      </div>
    </div>
  );
}
