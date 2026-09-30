// @ts-nocheck
/**
 * MessageActions.jsx
 * Botões de ação abaixo das mensagens de roteiro: Copiar, PDF Cliente, PDF Videomaker.
 * Reutilizável pelo RoteiroIAChat e outros componentes.
 */
import { Copy, Printer, Check } from "lucide-react";
import { exportPDFCliente, exportPDFVideomaker } from "./exportRoteirosPDF";
import { normalizeAIContent } from "@/services/ai/aiResponse";

export function isRoteiroContent(content) {
  if (!content) return false;
  const c = String(content);

  // Só mostra botões de PDF quando a mensagem realmente contém roteiro final.
  // Planejamento, briefing, orientação e conversa livre não devem liberar exportação.
  const hasVideoBlock = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(?:V[ÍI]DEO|Vídeo|Video)\s*\d+/i.test(c);
  const hasTakeOrScene = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?(?:Take\s*1|Cena\s*1):?/i.test(c);
  const hasCTA = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?(?:CTA\s*final|Chamada\s*final):?/i.test(c);

  return hasVideoBlock && (hasTakeOrScene || hasCTA);
}


export default function MessageActions({ content, clienteNome = "", canal = "", copiedId, msgId, onCopy, pdfPreviewOptions = {} }) {
  const isCopied = copiedId === msgId;
  const normalizedContent = normalizeAIContent(content);
  const showPdfActions = isRoteiroContent(normalizedContent);

  return (
    <div className="os-ai-action-strip os-ai-message-actions mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5">
      {/* Copiar */}
      <button
        type="button"
        onClick={() => onCopy(normalizedContent, msgId)}
        className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
      >
        {isCopied ? (
          <><Check className="h-2.5 w-2.5 text-green-500" /> Copiado!</>
        ) : (
          <><Copy className="h-2.5 w-2.5" /> Copiar</>
        )}
      </button>

      {showPdfActions && (
        <>
          {/* PDF Cliente */}
          <button
            type="button"
            onClick={() => exportPDFCliente(normalizedContent, clienteNome, canal, pdfPreviewOptions)}
            className="flex items-center gap-1 rounded-lg border border-next-pink/30 bg-next-pink/10 px-2 py-1 text-[10px] font-semibold text-next-pink hover:bg-next-pink/20 transition-colors"
          >
            <Printer className="h-2.5 w-2.5" /> PDF Cliente
          </button>

          {/* PDF Produção */}
          <button
            type="button"
            onClick={() => exportPDFVideomaker(normalizedContent, clienteNome, canal, pdfPreviewOptions)}
            className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2 py-1 text-[10px] font-semibold text-foreground hover:border-foreground/30 transition-colors"
          >
            <Printer className="h-2.5 w-2.5" /> PDF Produção
          </button>
        </>
      )}

    </div>
  );
}
