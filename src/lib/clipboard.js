// Chamado DIRETAMENTE no clique. No Safari o ClipboardItem aceita um Promise<Blob>
// e permite buscar o link depois sem perder a ativação do gesto do usuário.
export async function copyDeferredTextFromGesture(textPromise) {
  const resolvedText = Promise.resolve(textPromise).then((value) => String(value ?? ""));
  if (typeof ClipboardItem !== "undefined" && typeof navigator !== "undefined" && navigator.clipboard?.write) {
    try {
      const item = new ClipboardItem({
        "text/plain": resolvedText.then((value) => new Blob([value], { type: "text/plain" })),
      });
      // É obrigatório iniciar write() antes do primeiro await.
      await navigator.clipboard.write([item]);
      return { copied: true, text: await resolvedText };
    } catch {
      // PWA/in-app pode bloquear a API. Não descartar o link preparado.
    }
  }
  const text = await resolvedText;
  return { copied: await copyTextToClipboard(text), text };
}

export async function copyTextToClipboard(value) {
  const text = String(value ?? "");
  if (!text) return false;

  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Alguns navegadores no iOS/in-app bloqueiam a Clipboard API mesmo em HTTPS.
    }
  }

  if (typeof document === "undefined" || !document.body) return false;

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.top = "0";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);

  try {
    try {
      textarea.focus({ preventScroll: true });
    } catch {
      textarea.focus();
    }
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand?.("copy") === true;
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}
