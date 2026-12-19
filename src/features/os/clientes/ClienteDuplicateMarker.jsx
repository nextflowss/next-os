import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { authorizedDataService } from "@/services/access/access.service";

function checked(result, clientId) {
  if (result?.clientId !== clientId || typeof result?.value !== "boolean"
    || typeof result.revision !== "string" || !/^[1-9][0-9]*$/.test(result.revision)) throw new Error("Resposta não confirmada.");
  return result;
}

// Mounted only when the same-tenant native server advertises the capability.
export function ClienteDuplicateMarker({ empresaId, clientId }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const request = useRef(null);
  const lock = useRef(false);
  const mounted = useRef(false);
  const client = useQueryClient();
  useEffect(() => {
    mounted.current = true;
    let current = true;
    Promise.resolve().then(() => authorizedDataService.crmDuplicateMarker(empresaId, clientId))
      .then((result) => {
        if (!current) return;
        setState(checked(result, clientId));
        request.current = null;
        setMessage("");
      })
      .catch(() => { if (current) setMessage("Não foi possível conferir este marcador."); });
    return () => { current = false; mounted.current = false; };
  }, [empresaId, clientId, reload]);
  const toggle = async () => {
    if (!state || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      request.current ??= { value: !state.value, expectedRevision: state.revision, commandId: globalThis.crypto.randomUUID() };
      const result = checked(await authorizedDataService.crmDuplicateMarker(empresaId, clientId, request.current), clientId);
      if (!mounted.current) return;
      if (typeof result.recordedRevision !== "string") throw new Error("Gravação não confirmada.");
      setState(result);
      setMessage(result.replayed && result.recordedRevision !== result.revision
        ? "Operação anterior registrada; exibindo o estado mais recente."
        : "Marcador atualizado.");
      request.current = null;
      void client.invalidateQueries({ queryKey: nextOsKeys.clientes() });
    } catch {
      if (mounted.current) setMessage("Gravação não confirmada. Tente novamente ou confira o estado atual.");
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return (<div className="rounded-xl border border-border p-3 space-y-2">
    <p className="text-sm font-semibold">Possível duplicidade</p>
    {state && <button type="button" className="text-sm underline" aria-pressed={state.value} disabled={busy} onClick={toggle}>
      {state.value ? "Remover marca de duplicidade" : "Marcar possível duplicidade"}
    </button>}
    {message && <p className="text-sm text-muted-foreground" role="status">{message}</p>}
    {message && message !== "Marcador atualizado." && message !== "Operação anterior registrada; exibindo o estado mais recente." && <button type="button" disabled={busy} className="block text-sm underline"
      onClick={() => { setState(null); setReload((value) => value + 1); }}>Conferir estado atual</button>}
  </div>);
}
