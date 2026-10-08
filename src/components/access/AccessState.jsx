import { Ban, LockKeyhole, RefreshCw, ServerCrash } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";

export function AccessDenied() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center">
        <Ban className="mx-auto mb-4 h-10 w-10 text-red-400" />
        <h1 className="text-2xl font-black text-foreground">Acesso negado</h1>
        <p className="mt-2 text-sm text-muted-foreground">Seu perfil não permite acessar este módulo ou executar esta ação.</p>
      </div>
    </div>
  );
}

export function AccessNotReleased() {
  const { accessReason, user, logout, refreshAccess, accessResolutionStatus } = useAuth();
  const blocked = accessReason === "suspenso" || accessReason === "revogado";
  const checking = accessResolutionStatus === "loading";
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center">
        <LockKeyhole className="mx-auto mb-4 h-10 w-10 text-amber-400" />
        <h1 className="text-2xl font-black">Seu acesso ao Next OS não está liberado.</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {blocked
            ? "Este acesso está suspenso ou revogado. Fale com um administrador."
            : accessReason === "company_inactive"
              ? "A empresa vinculada à sua conta está indisponível. Fale com um administrador."
              : accessReason === "identity_mismatch"
                ? "A identidade da sessão não corresponde ao cadastro autorizado. Confira a conta conectada."
                : "Este e-mail ainda não foi autorizado neste ambiente. Confirme a conta conectada ou solicite autorização."}
        </p>
        {user?.email ? <p className="mt-3 break-all text-xs text-muted-foreground">Conta conectada: <span className="font-semibold text-foreground">{user.email}</span></p> : null}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" disabled={checking} onClick={() => void refreshAccess()}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">
            <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
            Verificar novamente
          </button>
          <button type="button" onClick={() => logout(true)} className="rounded-xl border border-border bg-secondary px-4 py-2 text-sm font-semibold hover:border-next-pink/40">
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}

export function AccessBackendUnavailable() {
  const { accessResolutionStatus, logout, refreshAccess } = useAuth();
  const retrying = accessResolutionStatus === "loading";
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center">
        <ServerCrash className="mx-auto mb-4 h-10 w-10 text-amber-400" />
        <h1 className="text-2xl font-black">Não foi possível validar seu acesso ao Next OS.</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Não foi possível confirmar o acesso nesta tentativa. Pode ser uma falha de sessão ou conexão; isso não significa que o cadastro tenha sido revogado. Nenhum módulo foi liberado.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            disabled={retrying}
            onClick={() => void refreshAccess()}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${retrying ? "animate-spin" : ""}`} />
            Tentar novamente
          </button>
          <button type="button" onClick={() => logout(true)} className="rounded-xl border border-border bg-secondary px-4 py-2 text-sm font-semibold hover:border-next-pink/40">
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}
