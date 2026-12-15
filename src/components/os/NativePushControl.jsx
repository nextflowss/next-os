import { useEffect, useRef, useState } from "react";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

function decodeKey(value) {
  const bytes = Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=")), c => c.charCodeAt(0));
  if (bytes.length !== 65 || bytes[0] !== 4) throw new Error("Chave Push inválida.");
  return bytes;
}
async function activeRegistration() {
  const registration = await navigator.serviceWorker.register("/os/push-worker.js", { scope: "/os/" });
  // Never reuse a root worker or another application registration.
  if (registration.scope !== new URL("/os/", location.origin).href) throw new Error("Escopo Push inválido.");
  const deadline = Date.now() + 8000;
  while (registration.active?.state !== "activated" && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  if (registration.active?.state !== "activated") throw new Error("Não foi possível ativar as notificações.");
  return registration;
}

export default function NativePushControl({ empresaId }) {
  const supported = typeof window !== "undefined" && "Notification" in window && "PushManager" in window && "serviceWorker" in navigator && window.isSecureContext;
  const [config, setConfig] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const active = useRef(false);
  const inFlight = useRef(false);
  useEffect(() => {
    active.current = true;
    let cancelled = false;
    if (supported && empresaId) invokeNextOSBackendFunction("manageWebPush", { operation: "config", empresaId }).then(result => {
      if (!cancelled && result?.canUnsubscribe === true) setConfig(result);
    }).catch(() => {});
    return () => { cancelled = true; active.current = false; };
  }, [empresaId, supported]);
  if (!supported || !config || !empresaId) return null;
  const canEnable = config.configured === true && typeof config.publicKey === "string" && Boolean(config.publicKey);
  async function change(enable) {
    if (enable && !canEnable) return;
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setStatus("");
    try {
      if (enable) {
        // Permission request starts on the actual user click (including iOS PWA).
        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error("Permissão de notificações não concedida.");
        if (!active.current) return;
        const registration = await activeRegistration();
        const key = decodeKey(config.publicKey);
        let subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          const actual = subscription.options.applicationServerKey;
          if (!actual || !new Uint8Array(actual).every((v,i) => v === key[i]) || actual.byteLength !== key.byteLength) throw new Error("O dispositivo utiliza outra chave Push.");
        } else {
          subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        }
        if (!active.current) return;
        const result = await invokeNextOSBackendFunction("manageWebPush", { operation: "subscribe", empresaId, subscription: subscription.toJSON() });
        if (result?.ok !== true || !result.subscriptionId) throw new Error("Cadastro não confirmado.");
        if (active.current) setStatus("Dispositivo cadastrado nesta empresa.");
      } else {
        const registration = await navigator.serviceWorker.getRegistration("/os/");
        if (!registration || registration.scope !== new URL("/os/", location.origin).href) { if (active.current) setStatus("Nenhum dispositivo cadastrado neste navegador."); return; }
        const subscription = await registration.pushManager.getSubscription();
        if (!subscription) { if (active.current) setStatus("Nenhum dispositivo cadastrado neste navegador."); return; }
        if (!active.current) return;
        const result = await invokeNextOSBackendFunction("manageWebPush", { operation: "unsubscribe", empresaId, endpoint: subscription.endpoint });
        if (result?.ok !== true) throw new Error("Desativação não confirmada.");
        // Do not destroy a browser subscription possibly owned by another account.
        if (active.current) setStatus(result.updated === 1 ? "Notificações desativadas nesta empresa." : "Nenhum vínculo ativo confirmado nesta empresa.");
      }
    } catch (error) {
      if (active.current) setStatus(error?.message || "Não foi possível concluir a configuração.");
    } finally {
      inFlight.current = false; if (active.current) setBusy(false);
    }
  }
  return <div className="mb-3 text-xs text-muted-foreground">
    <p className="mb-1 font-medium">Notificações do dispositivo</p>
    <div className="flex gap-3">{canEnable ? <button type="button" disabled={busy} className="text-next-cyan disabled:opacity-50" onClick={() => void change(true)}>Ativar</button> : null}<button type="button" disabled={busy} className="disabled:opacity-50" onClick={() => void change(false)}>Desativar</button></div>
    {status ? <p className="mt-1" role="status">{status}</p> : null}
  </div>;
}
