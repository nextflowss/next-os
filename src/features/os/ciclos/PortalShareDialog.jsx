import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Copy, Loader2, MessageCircle, ShieldCheck, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { copyTextToClipboard } from "@/lib/clipboard";
import { buildClientPortalMessage } from "./portalShareMessage";
import { buildPortalWhatsAppUrl, portalShareErrorMessage } from "./portalShareNavigation";

/**
 * Compartilhamento em duas fases:
 * 1. Prepara o link + confere o PIN existente (quando solicitado).
 * 2. O usuário toca diretamente no link WhatsApp.
 *
 * Nunca abre "about:blank" antes de concluir uma chamada assíncrona.
 * A consulta do PIN não o altera e não afeta as tentativas de login do cliente.
 */
export function PortalShareDialog({ share, onClose }) {
  const [typedPin, setTypedPin] = useState("");
  const [pinCheck, setPinCheck] = useState({ status: "idle", value: "", error: "" });
  const [copyFeedback, setCopyFeedback] = useState("");
  const [manualMessage, setManualMessage] = useState("");

  const initialPin = /^\d{4}$/.test(String(share?.initialPin || ""))
    ? String(share.initialPin)
    : "";
  const hasInitialPin = Boolean(initialPin);

  useEffect(() => {
    if (hasInitialPin || typedPin.length !== 4) {
      setPinCheck({ status: "idle", value: "", error: "" });
      return undefined;
    }

    let active = true;
    const entered = typedPin;
    setPinCheck({ status: "checking", value: entered, error: "" });
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", {
            operation: "verify_share_pin",
            clientId: share.clientId,
            pin: entered,
          }));
          if (!active) return;
          setPinCheck(result?.ok && result?.valid
            ? { status: "valid", value: entered, error: "" }
            : {
              status: "invalid", value: entered,
              error: "O PIN informado não confere com o já cadastrado. Sua senha continua a mesma.",
            });
        } catch (error) {
          if (!active) return;
          setPinCheck({
            status: "error",
            value: entered,
            error: portalShareErrorMessage(error),
          });
        }
      })();
    }, 300);

    return () => { active = false; clearTimeout(timer); };
  }, [typedPin, share.clientId, hasInitialPin]);

  const canIncludePin = hasInitialPin || (pinCheck.status === "valid" && pinCheck.value === typedPin);
  const sharePin = hasInitialPin ? initialPin : canIncludePin ? typedPin : "";
  const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";

  const withoutPinMessage = useMemo(
    () => buildClientPortalMessage(share.cliente, share.url, ""),
    [share.cliente, share.url],
  );
  const withPinMessage = useMemo(
    () => buildClientPortalMessage(share.cliente, share.url, sharePin),
    [share.cliente, share.url, sharePin],
  );
  const withoutPinHref = buildPortalWhatsAppUrl(share.phone, withoutPinMessage, userAgent);
  const withPinHref = canIncludePin
    ? buildPortalWhatsAppUrl(share.phone, withPinMessage, userAgent)
    : "";

  const copyPreparedMessage = async () => {
    const prepared = canIncludePin ? withPinMessage : withoutPinMessage;
    const copied = await copyTextToClipboard(prepared);
    setCopyFeedback(copied
      ? "Mensagem copiada. Você também pode colá-la manualmente no WhatsApp."
      : "Selecione e copie a mensagem abaixo.");
    setManualMessage(copied ? "" : prepared);
  };

  return (
    <div className="fixed inset-0 z-[810] flex items-center justify-center bg-black/75 p-4">
      <section role="dialog" aria-modal="true" aria-label="Compartilhar Portal do Cliente"
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-foreground">Compartilhar Portal do Cliente</h2>
            <p className="mt-1 truncate text-xs text-muted-foreground">{share.cliente?.nome || "Cliente"} · link permanente</p>
          </div>
          <button type="button" aria-label="Cancelar compartilhamento" onClick={onClose}
            className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-secondary">
            <X className="h-4 w-4" />
          </button>
        </div>

        {hasInitialPin ? (
          <p role="status" className="mt-4 flex items-start gap-2 rounded-lg border border-green-500/20 bg-green-500/10 px-3 py-2.5 text-xs leading-5 text-green-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            Primeiro acesso: o PIN foi configurado para este cliente e será incluído na mensagem. Você não precisa criar outro.
          </p>
        ) : (
          <>
            <p className="mt-4 text-xs leading-5 text-muted-foreground">
              <strong className="text-foreground">O cliente já tem PIN cadastrado.</strong> Ele continua válido.
              Para incluí-lo no WhatsApp, digite o PIN existente. Não é necessário criar uma nova senha.
            </p>
            <label htmlFor="portal-share-existing-pin" className="mt-3 block text-xs font-semibold text-foreground">
              PIN atual (opcional)
            </label>
            <input
              id="portal-share-existing-pin"
              aria-label="PIN atual do Portal"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]*"
              maxLength={4}
              value={typedPin}
              onChange={event => {
                setTypedPin(event.target.value.replace(/\D/g, "").slice(0, 4));
                setCopyFeedback("");
                setManualMessage("");
              }}
              placeholder="4 números"
              className="mt-1.5 w-full rounded-xl border border-border bg-background p-3 text-center text-base tracking-widest text-foreground outline-none focus:border-next-pink"
            />

            {typedPin.length === 4 && pinCheck.status === "checking" ? (
              <p role="status" className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Conferindo o PIN existente...
              </p>
            ) : null}
            {canIncludePin ? (
              <p role="status" className="mt-2 flex items-center gap-1.5 text-xs text-green-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> PIN conferido. Pronto para compartilhar sem alterar a senha.
              </p>
            ) : null}
            {typedPin.length === 4 && pinCheck.error && pinCheck.value === typedPin ? (
              <p role="alert" className="mt-2 text-xs leading-5 text-amber-300">{pinCheck.error}</p>
            ) : null}

            <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
              Não sabe o PIN? Envie somente o link: o cliente poderá usar o código que já recebeu.
              Uma troca de PIN só deve ser feita expressamente em Clientes.
            </p>
          </>
        )}

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <a
            href={withoutPinHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-green-500/25 bg-green-500/5 px-3 py-2.5 text-center text-xs font-semibold text-green-400 transition hover:bg-green-500/10"
          >
            <MessageCircle className="h-3.5 w-3.5" /> WhatsApp sem PIN
          </a>
          {canIncludePin ? (
            <a
              href={withPinHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-green-400/30 bg-green-500 px-3 py-2.5 text-center text-xs font-bold text-white transition hover:bg-green-500/90"
            >
              <MessageCircle className="h-3.5 w-3.5" /> Compartilhar com PIN
            </a>
          ) : (
            <button type="button" disabled aria-label="Compartilhar com PIN"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-green-500/20 bg-green-500/20 px-3 py-2.5 text-xs font-bold text-green-100 opacity-45">
              <MessageCircle className="h-3.5 w-3.5" /> Compartilhar com PIN
            </button>
          )}
        </div>

        <button type="button" onClick={() => void copyPreparedMessage()}
          className="mt-3 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-secondary/60 px-3 text-xs font-semibold text-foreground hover:bg-secondary">
          <Copy className="h-3.5 w-3.5" /> Copiar mensagem {canIncludePin ? "com PIN" : "sem PIN"}
        </button>
        {copyFeedback ? <p role="status" className="mt-2 text-xs leading-5 text-muted-foreground">{copyFeedback}</p> : null}
        {manualMessage ? (
          <textarea readOnly aria-label="Mensagem do portal para copiar manualmente"
            value={manualMessage}
            onFocus={event => event.currentTarget.select()}
            onClick={event => event.currentTarget.select()}
            rows={4}
            className="mt-2 w-full resize-y rounded-lg border border-border bg-background p-2 text-xs text-foreground"
          />
        ) : null}
        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
          O WhatsApp abrirá diretamente ao tocar no link. Se o navegador impedir a abertura, use “Copiar mensagem”.
        </p>
      </section>
    </div>
  );
}
