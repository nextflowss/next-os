import { Ban, LockKeyhole } from "lucide-react";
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
  const { accessReason, logout } = useAuth();
  const blocked = accessReason === "suspenso" || accessReason === "revogado";
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center">
        <LockKeyhole className="mx-auto mb-4 h-10 w-10 text-amber-400" />
        <h1 className="text-2xl font-black">Seu acesso ao Next OS não está liberado.</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {blocked ? "Este acesso está suspenso ou revogado. Fale com um administrador." : "Fale com um administrador para autorizar este e-mail."}
        </p>
        <button type="button" onClick={() => logout(true)} className="mt-6 rounded-xl border border-border bg-secondary px-4 py-2 text-sm font-semibold hover:border-next-pink/40">
          Sair
        </button>
      </div>
    </div>
  );
}
