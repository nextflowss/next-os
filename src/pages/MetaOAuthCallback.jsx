import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Loader2, TriangleAlert } from "lucide-react";
import { socialPublishingService } from "@/services/social/social-publishing.service";
import { base44 } from "@/api/base44Client";
import { appParams } from "@/lib/app-params";
import { publicUrl } from "@/lib/public-origin";

export default function MetaOAuthCallback() {
  const [status, setStatus] = useState("loading");
  const [message, setMessage] = useState("Concluindo a conexão com a Meta...");

  useEffect(() => {
    let active = true;
    async function complete() {
      const params = new URLSearchParams(window.location.search);
      const providerError = params.get("error_description") || params.get("error_message") || params.get("error");
      if (providerError) {
        if (active) {
          setStatus("error");
          setMessage(providerError === "access_denied" ? "A autorização foi cancelada." : providerError);
        }
        return;
      }
      const code = params.get("code") || "";
      const state = params.get("state") || "";
      if (!code || !state) {
        if (active) {
          setStatus("error");
          setMessage("A Meta não retornou os dados necessários para concluir a conexão.");
        }
        return;
      }
      if (!appParams.token) {
        setMessage("Restaurando sua sessão do Next OS para concluir a conexão com a Meta...");
        base44.auth.redirectToLogin(window.location.href);
        return;
      }
      try {
        await socialPublishingService.completeConnection({
          code,
          state,
          redirectUri: publicUrl("/oauth/meta/callback"),
        });
        if (!active) return;
        setStatus("success");
        setMessage("Conta Meta conectada. As Páginas disponíveis já foram sincronizadas.");
        window.setTimeout(() => window.location.replace("/os/config?social=connected"), 900);
      } catch (error) {
        if (!active) return;
        setStatus("error");
        setMessage(error?.message || "Não foi possível concluir a conexão Meta.");
      }
    }
    void complete();
    return () => { active = false; };
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-5 text-foreground">
      <div className="w-full max-w-lg rounded-3xl border border-border bg-card p-8 text-center shadow-2xl">
        {status === "loading" ? <Loader2 className="mx-auto h-10 w-10 animate-spin text-next-pink" /> : null}
        {status === "success" ? <CheckCircle2 className="mx-auto h-10 w-10 text-green-400" /> : null}
        {status === "error" ? <TriangleAlert className="mx-auto h-10 w-10 text-amber-400" /> : null}
        <h1 className="mt-5 text-xl font-black">Integração Meta</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{message}</p>
        {status === "error" ? <Link to="/os/config" className="mt-6 inline-flex rounded-xl bg-next-pink px-4 py-2.5 text-sm font-semibold text-white">Voltar às configurações</Link> : null}
      </div>
    </div>
  );
}
