import { useEffect, useState } from "react";
import { getNextosAIHealth } from "@/services/ai/nextosAIClient";

export default function useRoteiroAIHealth(ready) {
  const [configured, setConfigured] = useState(null);
  const [healthError, setHealthError] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    let lastCheckAt = 0;
    async function checkStatus() {
      // No Safari, focus/pageshow/visibilitychange disparam juntos e podem
      // multiplicar consultas health quando a plataforma já está em 429.
      const now = Date.now();
      if (now - lastCheckAt < 30_000) return;
      lastCheckAt = now;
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