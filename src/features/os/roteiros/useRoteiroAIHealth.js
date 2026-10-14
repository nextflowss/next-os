import { useEffect, useState } from "react";
import { getNextosAIHealth } from "@/services/ai/nextosAIClient";

export default function useRoteiroAIHealth(ready) {
  const [configured, setConfigured] = useState(null);
  const [healthError, setHealthError] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    async function checkStatus() {
      try {
        const health = await getNextosAIHealth();
        if (!active) return;
        setHealthError(false);
        setConfigured(health?.openai_configured === true);
      } catch {
        if (!active) return;
        setHealthError(true);
        // Falha de consulta não prova ausência da chave. A geração confirma.
      }
    }
    void checkStatus();
    const refreshAfterResume = () => {
      if (document.visibilityState === "visible") void checkStatus();
    };
    document.addEventListener("visibilitychange", refreshAfterResume);
    window.addEventListener("pageshow", refreshAfterResume);
    window.addEventListener("focus", refreshAfterResume);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refreshAfterResume);
      window.removeEventListener("pageshow", refreshAfterResume);
      window.removeEventListener("focus", refreshAfterResume);
    };
  }, [ready]);
  return { configured, healthError };
}