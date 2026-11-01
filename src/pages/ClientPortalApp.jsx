import { useEffect, useMemo, useState } from "react";
import { Building2, KeyRound, Loader2, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { configureAppInstallManifest } from "@/lib/portal-pwa";
import { ClientPortalInstallTip } from "@/features/client/ClientPortalInstallTip";
import CycleClientView from "@/pages/CycleClientView";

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
      setError(loginError?.message || "Dados de acesso inválidos.");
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
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4 text-foreground sm:p-6">
      <div className="pointer-events-none absolute -left-24 top-16 h-64 w-64 rounded-full bg-next-pink/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 bottom-10 h-72 w-72 rounded-full bg-next-cyan/10 blur-3xl" />
      <section className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] border border-border/80 bg-card/90 p-5 shadow-2xl backdrop-blur-xl sm:p-7">
        <div className="mx-auto flex h-13 w-13 items-center justify-center rounded-2xl border border-next-pink/20 bg-next-pink/10 text-next-pink">
          <LockKeyhole className="h-6 w-6" />
        </div>
        <div className="mt-4 text-center">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-next-cyan">Next · Portal do Cliente</p>
          <h1 className="mt-2 text-2xl font-black tracking-[-0.03em]">{heading}</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {remembered
              ? "Este aparelho já reconhece sua conta. Informe apenas seu PIN."
              : "Use o e-mail, CPF ou CNPJ cadastrado e o PIN de 4 números."}
          </p>
        </div>

        <form onSubmit={submitLogin} className="mt-6 space-y-3">
          {!remembered ? (
            <label className="block">
              <span className="mb-1.5 block text-xs font-bold text-muted-foreground">E-mail, CPF ou CNPJ</span>
              <div className="flex h-12 items-center gap-2 rounded-xl border border-border bg-background/70 px-3 focus-within:border-next-pink/50">
                <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                <input
                  value={identifier}
                  onChange={(event) => { setIdentifier(event.target.value); setError(""); setAccounts([]); }}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="seu@email.com ou documento"
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
                />
              </div>
            </label>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/45 px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Acesso reconhecido</p>
                <p className="truncate text-sm font-bold">{loginLabel || clientName || "Cliente"}</p>
              </div>
              <button type="button" onClick={switchAccount} className="shrink-0 text-xs font-bold text-next-cyan">
                Outro acesso
              </button>
            </div>
          )}

          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-muted-foreground">PIN</span>
            <div className="flex h-14 items-center gap-2 rounded-xl border border-border bg-background/70 px-3 focus-within:border-next-pink/50">
              <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                value={pin}
                onChange={(event) => { setPin(event.target.value.replace(/\D/g, "").slice(0, 4)); setError(""); setAccounts([]); }}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                maxLength={4}
                placeholder="••••"
                className="min-w-0 flex-1 bg-transparent text-center text-2xl font-black tracking-[0.4em] outline-none"
              />
            </div>
          </label>

          {error ? <p role="alert" className="rounded-xl border border-red-400/15 bg-red-400/[0.06] px-3 py-2 text-center text-xs text-red-300">{error}</p> : null}

          {accounts.length ? (
            <div className="rounded-xl border border-border bg-background/40 p-3">
              <p className="mb-2 text-xs font-bold">Escolha seu espaço</p>
              <div className="space-y-2">
                {accounts.map((account) => (
                  <button
                    key={account.clientId}
                    type="button"
                    disabled={busy}
                    onClick={() => void submitLogin(null, account.clientId)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-border bg-card px-3 text-left text-sm font-bold hover:border-next-pink/30 disabled:opacity-50"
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
              className="min-h-12 w-full rounded-xl bg-next-pink px-4 py-3 text-sm font-black text-white transition hover:brightness-95 disabled:opacity-50"
            >
              {busy ? <><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Entrando...</> : "Entrar no Portal"}
            </button>
          )}
        </form>

        <div className="mt-5 flex items-start gap-2 rounded-xl border border-emerald-400/15 bg-emerald-400/[0.05] px-3 py-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          <p className="text-[11px] leading-5 text-muted-foreground">
            Sua sessão fica ativa neste aparelho por até 7 dias. Depois, se a conta continuar reconhecida, basta informar o PIN.
          </p>
        </div>

        <div className="mt-4 flex justify-center"><ClientPortalInstallTip /></div>
      </section>
    </main>
  );
}
