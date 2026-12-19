import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { authorizedDataService } from "@/services/access/access.service";
import { getOperationalAccessScope } from "@/services/access/operational-cache";
import { projectNativeHistory, readNativeHistoryFilters } from "./nativeRoteiroHistory";

export default function NativeRoteiroHistory() {
  const [params] = useSearchParams();
  const { empresaId, user, canPerform, switchingWorkspace, accessResolutionStatus } = useAuth();
  const selectionKey = JSON.stringify(readNativeHistoryFilters(params));
  const [attempt, retry] = useState(0);
  const [loaded, setLoaded] = useState(null);
  const permitted = accessResolutionStatus === "allowed" && !switchingWorkspace
    && Boolean(empresaId && user?.id) && canPerform("read", "RoteiroGeracao");
  const accessScope = permitted ? getOperationalAccessScope() : "";
  const renderKey = JSON.stringify([empresaId, user?.id, accessScope, selectionKey, attempt]);

  useEffect(() => {
    if (!accessScope || selectionKey === "null") return;
    const selection = JSON.parse(selectionKey);
    let current = true;
    void authorizedDataService.listNativeRoteiroHistory({
      empresaId, accessScope, cycleId: selection.ciclo_mensal_id,
    }).then((rows) => {
      if (current && getOperationalAccessScope() === accessScope) {
        setLoaded({ key: renderKey, rows: projectNativeHistory(rows, selection, empresaId) });
      }
    }).catch((error) => {
      if (current && getOperationalAccessScope() === accessScope) {
        setLoaded({ key: renderKey, error: [401, 403].includes(error?.status) ? "access" : "unavailable" });
      }
    });
    return () => { current = false; };
  }, [accessScope, empresaId, renderKey, selectionKey]);

  const result = loaded?.key === renderKey ? loaded : null;
  const heading = <header className="space-y-2">
    <h1 className="text-xl font-semibold">Histórico de roteiros</h1>
    <p className="text-sm text-muted-foreground">Consulte as gerações registradas. O chat e a publicação de roteiros não estão integrados nesta tela.</p>
  </header>;
  return (
    <section className="mx-auto w-full max-w-3xl space-y-4 overflow-auto px-3 py-5 sm:px-6">
      {heading}
      {selectionKey !== "{}" && <Link to="/os/roteiros" className="underline">Ver histórico sem filtro</Link>}
      {switchingWorkspace ? <p role="status">Trocando de empresa…</p> :
        !permitted || !accessScope ? <p role="alert">Não foi possível confirmar seu acesso ao histórico.</p> :
        selectionKey === "null" ? <p role="alert">O link não identifica um roteiro ou ciclo válido.</p> :
        !result ? <p role="status">Carregando histórico…</p> :
        result.error ? (
          <div className="space-y-2">
            <p role="alert">{result.error === "access" ? "Seu acesso ao histórico não foi confirmado." : "Não foi possível carregar o histórico."}</p>
            {result.error !== "access" && <button type="button" onClick={() => retry((value) => value + 1)} className="rounded-md border px-3 py-2">Tentar novamente</button>}
          </div>
        ) : result.rows.length === 0 ? <p>Nenhuma geração registrada para esta consulta.</p> : (
          <ul aria-label="Gerações de roteiros" className="space-y-3">
            {result.rows.map((row) => (
              <li key={row.id} className="space-y-2 break-words rounded-lg border p-3">
                <h2 className="font-medium">{row.sequence ? `Geração ${row.sequence}` : "Geração registrada"}</h2>
                <p className="text-sm">{row.approval}{row.count != null ? ` · ${row.count} roteiro(s)` : ""}</p>
                {row.titles.length > 0 && <ol className="list-decimal space-y-1 pl-5">{row.titles.map((title, index) => <li key={index}>{title}</li>)}</ol>}
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

