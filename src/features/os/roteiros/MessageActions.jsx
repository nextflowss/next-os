// @ts-nocheck
/**
 * MessageActions.jsx
 * Botões de ação abaixo das mensagens de roteiro: Copiar, PDF Cliente, PDF Videomaker.
 * Reutilizável pelo RoteiroIAChat e outros componentes.
 */
import { Copy, Printer, Check } from "lucide-react";
import { exportPDFCliente, exportPDFVideomaker } from "./exportRoteirosPDF";

export function isRoteiroContent(content) {
  if (!content) return false;
  const c = content;
  return (
    (c.includes("**Vídeo") && (c.includes("**Take") || c.includes("**Título do vídeo"))) ||
    c.includes("Take 1:") ||
    c.includes("**Take 1:**") ||
    c.includes("CTA final:") ||
    c.includes("Checklist para o videomaker")
  );
}

export default function MessageActions({ content, clienteNome = "", canal = "", copiedId, msgId, onCopy }) {
  const isCopied = copiedId === msgId;

  return (
    <div className="flex items-center gap-1.5 px-1 mt-1.5 flex-wrap">
      {/* Copiar */}
      <button
        type="button"
        onClick={() => onCopy(content, msgId)}
        className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
      >
        {isCopied ? (
          <><Check className="h-2.5 w-2.5 text-green-500" /> Copiado!</>
        ) : (
          <><Copy className="h-2.5 w-2.5" /> Copiar</>
        )}
      </button>

      {/* PDF Cliente */}
      <button
        type="button"
        onClick={() => exportPDFCliente(content, clienteNome, canal)}
        className="flex items-center gap-1 rounded-lg border border-next-pink/30 bg-next-pink/10 px-2 py-1 text-[10px] font-semibold text-next-pink hover:bg-next-pink/20 transition-colors"
      >
        <Printer className="h-2.5 w-2.5" /> PDF Cliente
      </button>

      {/* PDF Videomaker */}
      <button
        type="button"
        onClick={() => exportPDFVideomaker(content, clienteNome, canal)}
        className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2 py-1 text-[10px] font-semibold text-foreground hover:border-foreground/30 transition-colors"
      >
        <Printer className="h-2.5 w-2.5" /> PDF Videomaker
      </button>
    </div>
  );
}