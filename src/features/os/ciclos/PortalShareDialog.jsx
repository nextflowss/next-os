import { useMemo, useState } from "react";
import { CheckCircle2, Copy, MessageCircle, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { copyTextToClipboard } from "@/lib/clipboard";
import { buildClientPortalMessage } from "./portalShareMessage";
import { buildPortalWhatsAppUrl } from "./portalShareNavigation";

export function PortalShareDialog({ share, onClose }) {
  const [copyFeedback, setCopyFeedback] = useState("");
  const [manualMessage, setManualMessage] = useState("");
  const initialPin = /^\d{4}$/.test(String(share?.initialPin || "")) ? String(share.initialPin) : "";
  const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const message = useMemo(
    () => buildClientPortalMessage(share.cliente, share.url, initialPin),
    [share.cliente, share.url, initialPin],
  );
  const whatsappHref = buildPortalWhatsAppUrl(share.phone, message, userAgent);

  const copyPreparedMessage = async () => {
    const copied = await copyTextToClipboard(message);
    setCopyFeedback(copied
      ? "Mensagem copiada. Você também pode colá-la manualmente no WhatsApp."
      : "Selecione e copie a mensagem abaixo.");
    setManualMessage(copied ? "" : message);
  };

  return (
    <div className="fixed inset-0 z-[810] flex items-center justify-center bg-black/75 p-4">
      <section role="dialog" aria-modal="true" aria-label="Compartilhar Portal do Cliente"
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-foreground">Compartilhar Portal do Cliente</h2>
            <p className="mt-1 truncate text-xs text-muted-foreground">{share.cliente?.nome_fantasia || share.cliente?.nome || "Cliente"} · app permanente</p>
          </div>
          <button type="button" aria-label="Cancelar compartilhamento" onClick={onClose}
            className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-secondary">
            <X className="h-4 w-4" />
          </button>
        </div>

        {share.automaticWhatsAppStatus === "sent" ? (
          <div role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-3 text-xs leading-5 text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            <div>
              <strong className="block text-emerald-200">Mensagem enviada</strong>
              O Portal foi enviado automaticamente para o WhatsApp cadastrado. Se quiser, você ainda pode reenviar manualmente abaixo.
            </div>
          </div>
        ) : ["failed", "unavailable"].includes(share.automaticWhatsAppStatus) ? (
          <div role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-3 py-3 text-xs leading-5 text-amber-100">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div>
              <strong className="block text-amber-200">Envio automático não concluído</strong>
              Você pode enviar manualmente pelo botão abaixo ou copiar a mensagem.
            </div>
          </div>
        ) : null}

        {initialPin ? (
          <div role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.07] px-3 py-3 text-xs leading-5 text-emerald-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong className="block text-foreground">Primeiro acesso</strong>
              O PIN acabou de ser criado e será enviado nesta mensagem uma única vez. Nos próximos compartilhamentos, apenas o link será enviado.
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-border bg-background/40 px-3 py-3 text-xs leading-5 text-muted-foreground">
            <strong className="block text-foreground">O cliente já possui acesso.</strong>
            Este compartilhamento envia apenas o link do Portal. Se a sessão ainda estiver ativa, ele entra direto; se for necessário autenticar, usa o PIN que já possui.
          </div>
        )}

        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-black text-white transition hover:bg-green-700"
        >
          <MessageCircle className="h-4 w-4" /> Enviar pelo WhatsApp
        </a>

        <button type="button" onClick={() => void copyPreparedMessage()}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-secondary/60 px-3 text-xs font-semibold text-foreground hover:bg-secondary">
          <Copy className="h-3.5 w-3.5" /> Copiar mensagem
        </button>

        {copyFeedback ? <p role="status" className="mt-2 text-xs leading-5 text-muted-foreground">{copyFeedback}</p> : null}
        {manualMessage ? (
          <textarea readOnly aria-label="Mensagem do portal para copiar manualmente"
            value={manualMessage}
            onFocus={event => event.currentTarget.select()}
            onClick={event => event.currentTarget.select()}
            rows={6}
            className="mt-2 w-full resize-y rounded-lg border border-border bg-background p-2 text-xs text-foreground"
          />
        ) : null}

        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
          O link abre o Portal global e leva o cliente diretamente para este acompanhamento depois da autenticação.
        </p>
      </section>
    </div>
  );
}
