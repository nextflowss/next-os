import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Building2, KeyRound, Loader2, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { configureAppInstallManifest } from "@/lib/portal-pwa";
import { ClientPortalInstallTip } from "@/features/client/ClientPortalInstallTip";
import CycleClientView from "@/pages/CycleClientView";
import NextLogo from "@/components/NextLogo";

const STORAGE = {
  token: "nextos:client-portal:token:v1",
  session: "nextos:client-portal:session:v1",
  handle: "nextos:client-portal:handle:v1",
  label: "nextos:client-portal:label:v1",
  clientName: "nextos:client-portal:client-name:v1",
};

function stored(key) {
  if (typeof window === "undefined") return "";
  try { return window.localStorage.getItem(key) || ""; } catch { return ""; }
}

function store(key, value) {
  if (typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // O portal segue funcional sem persistência local.
  }
}

function clearSessionOnly() {
  store(STORAGE.token, "");
  store(STORAGE.session, "");
}

function clearPortalIdentity() {
  Object.values(STORAGE).forEach((key) => store(key, ""));
}

function portalLoginErrorMessage(error) {
  const normalized = normalizeBase44FunctionError(error);
  if (normalized.code === "PORTAL_PIN_LOCKED" || normalized.status === 429) {
    return normalized.message || "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
  }
  if (normalized.code === "PORTAL_CYCLE_ACCOUNT_MISMATCH") {
    return normalized.message || "Este link pertence a outro acesso.";
  }
  if (normalized.code === "PORTAL_LOGIN_INVALID" || normalized.status === 401) {
    return "E-mail, CPF/CNPJ ou PIN incorretos. Confira os dados e tente novamente.";
  }
  if (normalized.status && normalized.status >= 500) {
    return "Não foi possível acessar o Portal agora. Tente novamente em instantes.";
  }
  const message = normalized.message || "";
  return /status code\s+\d+/i.test(message)
    ? "Não foi possível acessar o Portal. Confira seus dados e tente novamente."
    : (message || "Dados de acesso inválidos.");
}

export default function ClientPortalApp() {
  const [searchParams] = useSearchParams();
  const requestedCycleId = String(searchParams.get("c") || "").trim();
  const [portalToken, setPortalToken] = useState(() => stored(STORAGE.token));
  const [portalSession, setPortalSession] = useState(() => stored(STORAGE.session));
  const [loginHandle, setLoginHandle] = useState(() => stored(STORAGE.handle));
  const [loginLabel, setLoginLabel] = useState(() => stored(STORAGE.label));
  const [clientName, setClientName] = useState(() => stored(STORAGE.clientName));
  const [status, setStatus] = useState(() => portalToken && portalSession ? "checking" : "login");
  const [identifier, setIdentifier] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [accounts, setAccounts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [ignoreRequestedCycle, setIgnoreRequestedCycle] = useState(false);

  useEffect(() => {
    configureAppInstallManifest("/portal");
  }, []);

  useEffect(() => {
    if (!portalToken || !portalSession) {
      setStatus("login");
      return;
    }
    let active = true;
    setStatus("checking");
    void (async () => {
      try {
        const result = unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", {
          operation: "portal_resume",
          token: portalToken,
          session: portalSession,
          ...(requestedCycleId ? { cycleId: requestedCycleId } : {}),
        }));
        if (!active) return;
        if (!result?.ok) throw new Error("Sessão expirada.");
        if (requestedCycleId && result.cycleAllowed === false) {
          setStatus("cycle_mismatch");
          return;
        }
        if (result.loginLabel) {
          setLoginLabel(result.loginLabel);
          store(STORAGE.label, result.loginLabel);
        }
        if (result.clientName) {
          setClientName(result.clientName);
          store(STORAGE.clientName, result.clientName);
        }
        setStatus("authenticated");
      } catch {
        if (!active) return;
        clearSessionOnly();
        setPortalToken("");
        setPortalSession("");
        setStatus("login");
      }
    })();
    return () => { active = false; };
  }, [portalToken, portalSession, requestedCycleId]);

  const remembered = Boolean(loginHandle);
  const heading = useMemo(() => remembered
    ? (clientName ? `Olá, ${clientName}` : "Bem-vindo de volta")
    : "Portal do Cliente", [remembered, clientName]);

  const completeLogin = (result) => {
    setPortalToken(result.token);
    setPortalSession(result.session);
    setLoginHandle(result.handle || "");
    setLoginLabel(result.loginLabel || "");
    setClientName(result.clientName || "");
    store(STORAGE.token, result.token);
    store(STORAGE.session, result.session);
    store(STORAGE.handle, result.handle || "");
    store(STORAGE.label, result.loginLabel || "");
    store(STORAGE.clientName, result.clientName || "");
    setPin("");
    setAccounts([]);
    setStatus("authenticated");
  };

  const submitLogin = async (event, clientId = "") => {
    event?.preventDefault?.();
    const normalizedPin = String(pin || "").replace(/\D/g, "").slice(0, 4);
    if (!/^\d{4}$/.test(normalizedPin)) {
      setError("Digite os 4 números do PIN.");
      return;
    }
    if (!remembered && !String(identifier || "").trim()) {
      setError("Informe seu e-mail, CPF ou CNPJ.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const result = unwrapBase44FunctionResponse(await base44.functions.invoke("cycleShare", {
        operation: "portal_login",
        pin: normalizedPin,
        ...(remembered ? { handle: loginHandle } : { identifier: String(identifier || "").trim() }),
        ...(clientId ? { clientId } : {}),
        ...(requestedCycleId ? { cycleId: requestedCycleId } : {}),
      }));
      if (result?.requiresSelection && Array.isArray(result.accounts)) {
        setAccounts(result.accounts);
        return;
      }
      if (!result?.token || !result?.session) throw new Error("Não foi possível acessar o Portal.");
      completeLogin(result);
    } catch (loginError) {
      setError(portalLoginErrorMessage(loginError));
    } finally {
      setBusy(false);
    }
  };

  const switchAccount = () => {
    clearPortalIdentity();
    setPortalToken("");
    setPortalSession("");
    setLoginHandle("");
    setLoginLabel("");
    setClientName("");
    setIdentifier("");
    setPin("");
    setAccounts([]);
    setError("");
    setIgnoreRequestedCycle(false);
    setStatus("login");
  };

  const logout = () => {
    switchAccount();
  };

  if (status === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <div className="text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-next-pink" />
          <p className="mt-3 text-sm font-semibold">Abrindo seu Portal...</p>
        </div>
      </main>
    );
  }

  if (status === "cycle_mismatch") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-md rounded-[1.75rem] border border-border bg-card p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/20 bg-amber-400/10 text-amber-300">
            <LockKeyhole className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-xl font-black">Este link pertence a outro acesso</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Este aparelho está conectado a {clientName || "outro cliente"}. Para abrir o ciclo compartilhado, entre com os dados do cliente que recebeu o link.
          </p>
          <button type="button" onClick={switchAccount} className="mt-5 min-h-12 w-full rounded-xl bg-next-pink px-4 text-sm font-black text-white">
            Trocar acesso
          </button>
          <button type="button" onClick={() => { setIgnoreRequestedCycle(true); setStatus("authenticated"); }} className="mt-2 min-h-11 w-full rounded-xl border border-border bg-background px-4 text-xs font-bold">
            Continuar no meu Portal
          </button>
        </section>
      </main>
    );
  }

  if (status === "authenticated" && portalToken && portalSession) {
    return (
      <CycleClientView
        tokenOverride={portalToken}
        sessionOverride={portalSession}
        globalMode
        initialCycleId={ignoreRequestedCycle ? "" : requestedCycleId}
        onPortalLogout={logout}
      />
    );
  }

  return (
    <main className="client-portal-login relative flex min-h-[100dvh] items-start justify-center overflow-hidden bg-background px-4 pb-6 pt-[max(1.25rem,env(safe-area-inset-top))] text-foreground sm:items-center sm:p-6">
      <div className="client-portal-login-grid pointer-events-none absolute inset-0" />
      <div className="pointer-events-none absolute -left-28 -top-20 h-72 w-72 rounded-full bg-next-pink/[0.12] blur-3xl" />
      <div className="pointer-events-none absolute -right-28 bottom-[-3rem] h-80 w-80 rounded-full bg-next-cyan/10 blur-3xl" />

      <section className="client-portal-login-card relative mt-[clamp(0rem,5vh,2.5rem)] w-full max-w-md overflow-hidden rounded-[1.75rem] border border-border/70 bg-card/90 p-4 shadow-2xl backdrop-blur-xl sm:mt-0 sm:p-6">
        <div className="client-portal-login-accent pointer-events-none absolute inset-x-0 top-0 h-px" />

        <div className="flex items-center justify-between gap-4">
          <NextLogo size="sm" className="max-w-[5.75rem]" />
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-next-pink/20 bg-next-pink/10 text-next-pink shadow-[0_8px_26px_hsl(var(--next-pink)/0.12)]">
            <LockKeyhole className="h-[18px] w-[18px]" />
          </div>
        </div>

        <div className="mt-5">
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-next-cyan">Portal do Cliente</p>
          <h1 className="mt-1.5 text-[1.65rem] font-black leading-tight tracking-[-0.04em] sm:text-3xl">{heading}</h1>
          <p className="mt-2 max-w-sm text-[13px] leading-5 text-muted-foreground sm:text-sm sm:leading-6">
            {remembered
              ? "Este aparelho já reconhece sua conta. Informe apenas seu PIN para continuar."
              : "Acesse seus materiais, aprovações e informações com seu e-mail, CPF ou CNPJ e PIN."}
          </p>
        </div>

        <form onSubmit={submitLogin} className="mt-5 space-y-3.5">
          {!remembered ? (
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-bold text-foreground/70">E-mail, CPF ou CNPJ</span>
              <div className="group flex min-h-[3.25rem] items-center gap-2.5 rounded-2xl border border-border/80 bg-background/55 px-3 transition focus-within:border-next-pink/45 focus-within:bg-background/75 focus-within:ring-4 focus-within:ring-next-pink/[0.06]">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary/70 text-muted-foreground transition group-focus-within:text-next-pink">
                  <UserRound className="h-4 w-4" />
                </span>
                <input
                  value={identifier}
                  onChange={(event) => { setIdentifier(event.target.value); setError(""); setAccounts([]); }}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="seu@email.com ou documento"
                  className="min-w-0 flex-1 bg-transparent py-3 text-[15px] outline-none placeholder:text-muted-foreground/45"
                />
              </div>
            </label>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-background/45 px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-[9px] font-black uppercase tracking-[0.16em] text-next-cyan">Acesso reconhecido</p>
                <p className="mt-0.5 truncate text-sm font-bold">{loginLabel || clientName || "Cliente"}</p>
              </div>
              <button type="button" onClick={switchAccount} className="shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-next-cyan hover:bg-next-cyan/10">
                Outro acesso
              </button>
            </div>
          )}

          <label className="block">
            <span className="mb-1.5 block text-[11px] font-bold text-foreground/70">PIN de 4 números</span>
            <div className="group flex min-h-[3.25rem] items-center gap-2.5 rounded-2xl border border-border/80 bg-background/55 px-3 transition focus-within:border-next-pink/45 focus-within:bg-background/75 focus-within:ring-4 focus-within:ring-next-pink/[0.06]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary/70 text-muted-foreground transition group-focus-within:text-next-pink">
                <KeyRound className="h-4 w-4" />
              </span>
              <input
                value={pin}
                onChange={(event) => { setPin(event.target.value.replace(/\D/g, "").slice(0, 4)); setError(""); setAccounts([]); }}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                maxLength={4}
                placeholder="••••"
                className="min-w-0 flex-1 bg-transparent py-2.5 text-center text-xl font-black tracking-[0.48em] outline-none placeholder:text-muted-foreground/45"
              />
              <span className="w-8 shrink-0" aria-hidden="true" />
            </div>
          </label>

          {error ? <p role="alert" className="rounded-xl border border-red-400/15 bg-red-400/[0.06] px-3 py-2.5 text-center text-xs font-semibold text-red-300">{error}</p> : null}

          {accounts.length ? (
            <div className="rounded-2xl border border-border/70 bg-background/40 p-3">
              <p className="mb-2 text-xs font-bold">Escolha seu espaço</p>
              <div className="space-y-2">
                {accounts.map((account) => (
                  <button
                    key={account.clientId}
                    type="button"
                    disabled={busy}
                    onClick={() => void submitLogin(null, account.clientId)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-border bg-card px-3 text-left text-sm font-bold transition hover:border-next-pink/30 hover:bg-next-pink/[0.03] disabled:opacity-50"
                  >
                    <Building2 className="h-4 w-4 text-next-purple" />
                    {account.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <button
              type="submit"
              disabled={busy || pin.length !== 4}
              className="group flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-next-pink via-next-purple to-next-pink bg-[length:200%_100%] px-4 py-3 text-sm font-black text-white shadow-[0_14px_34px_hsl(var(--next-pink)/0.18)] transition hover:bg-[position:100%_0] hover:brightness-105 disabled:cursor-not-allowed disabled:from-secondary disabled:via-secondary disabled:to-secondary disabled:text-muted-foreground disabled:shadow-none"
            >
              {busy
                ? <><Loader2 className="h-4 w-4 animate-spin" />Entrando...</>
                : <>Entrar no Portal <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></>}
            </button>
          )}
        </form>

        <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-emerald-400/[0.12] bg-emerald-400/[0.045] px-3.5 py-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-400/10 text-emerald-300">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <p className="text-[11px] leading-[1.125rem] text-muted-foreground">
            Sessão segura por até <strong className="font-bold text-foreground/80">7 dias</strong>. Depois, basta informar o PIN novamente.
          </p>
        </div>

        <div className="mt-3 border-t border-border/55 pt-3">
          <div className="flex justify-center"><ClientPortalInstallTip /></div>
        </div>
      </section>
    </main>
  );
}
