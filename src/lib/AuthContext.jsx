import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { appParams } from "@/lib/app-params";
import { accessService } from "@/services/access/access.service";
import { canAccessModule as profileCanAccessModule, canPerform as profileCanPerform, getEffectiveModules, normalizeAccessProfile } from "@/security/access-control";
import { getSelectedNextOSEmpresaId, setCurrentAccessProfile, setSelectedNextOSEmpresaId } from "@/security/access-session";
import { clearAIHistorySession } from "@/features/os/roteiros/aiHistoryCache";

const AuthContext = createContext(undefined);

function classifyAuthError(error) {
  const reason = error?.data?.extra_data?.reason || error?.response?.data?.extra_data?.reason;
  if (reason === "user_not_registered") return { type: "user_not_registered", message: "Usuário não registrado na Base44." };
  if (error?.status === 401 || error?.status === 403) return { type: "auth_required", message: "Autenticação necessária." };
  return { type: "unknown", message: error?.message || "Não foi possível validar a sessão." };
}

function backendAccessError(error) {
  const status = accessErrorStatus(error);
  // A Function resolve_current_access retorna HTTP 200 com allowed=false
  // quando o perfil foi efetivamente negado. Um 401/403 de transporte/SDK
  // não comprova revogação: nunca liberar módulos, mas oferecer revalidação.
  return {
    status: "backend_error",
    reason: "access_check_failed",
    error: {
      type: "backend_unavailable",
      message: "Não foi possível confirmar seu acesso ao Next OS.",
      status: status || undefined,
    },
  };
}

function accessErrorStatus(error) {
  return Number(error?.status ?? error?.response?.status ?? error?.data?.status ?? 0);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function resolveAccessWithResumeRetry(empresaId = "") {
  let lastError;
  for (const delay of [0, 450, 1200]) {
    if (delay) await sleep(delay);
    try {
      return await accessService.resolveCurrentAccess(empresaId);
    } catch (error) {
      lastError = error;
      if (error?.retryHandled) throw error;
      const status = accessErrorStatus(error);
      // iOS/PWA can resume before the auth cookie/token is fully usable. A
      // single 401/403 during resume is not enough evidence to revoke access.
      if (![0, 401, 403, 408, 429, 502, 503, 504].includes(status) && status < 500) throw error;
    }
  }
  throw lastError;
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [accessProfile, setAccessProfile] = useState(null);
  const [accessReason, setAccessReason] = useState("unauthenticated");
  const [policy, setPolicy] = useState(null);
  const [nativeAdmin, setNativeAdmin] = useState(false);
  const [nativeCapabilities, setNativeCapabilities] = useState({ invite: false, resend: false, removal: false, crmDuplicateMarker: false, manualAgenda: null, catalogDraftMetadataId: "", catalogDraftMetadataIds: [] });
  const [workspaces, setWorkspaces] = useState([]);
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [nativeLogout, setNativeLogout] = useState(null);
  const nativeLogoutPendingRef = useRef(false);
  const [accessResolutionStatus, setAccessResolutionStatus] = useState("idle");
  const [accessResolutionError, setAccessResolutionError] = useState(null);
  const accessRecoveryCountRef = useRef(0);
  const accessRefreshPendingRef = useRef(null);
  // Discard responses from a previous login or workspace, even if they arrive later.
  const authGenerationRef = useRef(0);
  const workspaceSwitchPendingRef = useRef(false);
  const lastResumeRefreshRef = useRef(0);

  const applyAccessResolution = useCallback((resolved) => {
    const normalized = resolved?.accessProfile ? normalizeAccessProfile(resolved.accessProfile) : null;
    const billingRecovery = resolved?.reason === "billing_recovery"
      && normalized?.empresa_billing_recovery_only === true
      && normalized?.isAdmin === true;
    const allowed = (resolved?.allowed === true || billingRecovery) && normalized?.status === "ativo";
    setAccessProfile(normalized);
    setCurrentAccessProfile(allowed ? normalized : null);
    if (!allowed) clearAIHistorySession();
    setAccessReason(String(resolved?.reason || "profile_missing"));
    setPolicy(resolved?.policy || null);
    setNativeAdmin(resolved?.nativeAdmin === true);
    setNativeCapabilities({
      invite: resolved?.nativeInviteSupported === true,
      resend: resolved?.nativeResendSupported === true,
      removal: resolved?.nativeRemovalSupported === true,
      crmDuplicateMarker: allowed && appParams.nativeSession === true && resolved?.nativeCrmDuplicateMarker === true,
      manualAgenda: allowed && appParams.nativeSession === true && typeof resolved?.nativeManualAgenda?.projectId === "string"
        && resolved.nativeManualAgenda.profileId === normalized?.id ? resolved.nativeManualAgenda : null,
      catalogDraftMetadataId: allowed && appParams.nativeSession === true && typeof resolved?.nativeCatalogDraftMetadataId === "string"
        ? resolved.nativeCatalogDraftMetadataId : "",
      catalogDraftMetadataIds: allowed && appParams.nativeSession === true && Array.isArray(resolved?.nativeCatalogDraftMetadataIds)
        ? resolved.nativeCatalogDraftMetadataIds.slice(0, 200).filter((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(id))
        : [],
    });
    setAccessResolutionStatus(allowed ? "allowed" : "denied");
    setAccessResolutionError(null);
    return allowed ? normalized : null;
  }, []);

  const applyAccessFailure = useCallback((error) => {
    const failure = backendAccessError(error);
    setAccessProfile(null);
    setCurrentAccessProfile(null);
    clearAIHistorySession();
    setAccessReason(failure.reason);
    setPolicy(null);
    setNativeAdmin(false);
    setNativeCapabilities({ invite: false, resend: false, removal: false, crmDuplicateMarker: false, manualAgenda: null, catalogDraftMetadataId: "", catalogDraftMetadataIds: [] });
    setAccessResolutionStatus(failure.status);
    setAccessResolutionError(failure.error);
  }, []);

  const checkUserAuth = useCallback(async () => {
    if (nativeLogoutPendingRef.current) return;
    const generation = ++authGenerationRef.current;
    accessRefreshPendingRef.current = null;
    workspaceSwitchPendingRef.current = false;
    setSwitchingWorkspace(false);
    const current = () => generation === authGenerationRef.current;
    setIsLoadingAuth(true);
    setAuthError(null);
    setAccessResolutionStatus("loading");
    setAccessResolutionError(null);
    try {
      const currentUser = await base44.auth.me();
      if (!current()) return;
      if (!currentUser) throw Object.assign(new Error("Sessão ausente."), { status: 401 });
      setUser(currentUser);
      setIsAuthenticated(true);
      try {
        const availableWorkspaces = await accessService.listMyWorkspaces();
        if (!current()) return;
        setWorkspaces(availableWorkspaces);
        const savedEmpresaId = getSelectedNextOSEmpresaId();
        const selected = availableWorkspaces.find((item) => item.empresaId === savedEmpresaId)?.empresaId
          || availableWorkspaces[0]?.empresaId
          || "";
        if (selected) setSelectedNextOSEmpresaId(selected);
        const resolved = await resolveAccessWithResumeRetry(selected);
        if (current()) applyAccessResolution(resolved);
      } catch (error) {
        if (current()) applyAccessFailure(error);
      }
    } catch (error) {
      if (!current()) return;
      setUser(null);
      setAccessProfile(null);
      setCurrentAccessProfile(null);
      setIsAuthenticated(false);
      setAccessReason("unauthenticated");
      setAccessResolutionStatus("idle");
      setAccessResolutionError(null);
      setAuthError(classifyAuthError(error));
    } finally {
      if (current()) { setAuthChecked(true); setIsLoadingAuth(false); }
    }
  }, [applyAccessFailure, applyAccessResolution]);

  useEffect(() => {
    if (appParams.token || appParams.nativeSession === true) void checkUserAuth();
    else {
      setAuthChecked(true);
      setIsLoadingAuth(false);
      setAccessResolutionStatus("idle");
    }
  }, [checkUserAuth]);

  const logout = useCallback((shouldRedirect = true) => {
    if (nativeLogoutPendingRef.current) return;
    authGenerationRef.current++;
    accessRefreshPendingRef.current = null;
    workspaceSwitchPendingRef.current = false;
    setSwitchingWorkspace(false);
    setWorkspaces([]);
    setIsLoadingAuth(false);
    setAuthChecked(true);
    setSelectedNextOSEmpresaId("");
    clearAIHistorySession();
    setUser(null);
    setAccessProfile(null);
    setCurrentAccessProfile(null);
    setIsAuthenticated(false);
    setAccessReason("unauthenticated");
    setPolicy(null);
    setNativeAdmin(false);
    setNativeCapabilities({ invite: false, resend: false, removal: false, crmDuplicateMarker: false, manualAgenda: null, catalogDraftMetadataId: "", catalogDraftMetadataIds: [] });
    setAccessResolutionStatus("idle");
    setAccessResolutionError(null);
    setAuthError(null);
    if (appParams.nativeSession === true) {
      // Keep the router and the signed-out shell offscreen until the server
      // confirms revocation and the native client replaces the document.
      nativeLogoutPendingRef.current = true;
      setNativeLogout("pending");
      void Promise.resolve().then(() => base44.auth.logout()).catch(() => {
        nativeLogoutPendingRef.current = false;
        setNativeLogout("error");
      });
    } else {
      base44.auth.logout(shouldRedirect ? "/entrar" : undefined);
    }
  }, []);

  const navigateToLogin = useCallback(() => base44.auth.redirectToLogin(window.location.href), []);
  const refreshAccess = useCallback(async () => {
    if (!isAuthenticated || accessRefreshPendingRef.current !== null || workspaceSwitchPendingRef.current) return null;
    const generation = authGenerationRef.current;
    accessRefreshPendingRef.current = generation;
    // A successful current profile remains visible during verification, but
    // after retries are exhausted no stale profile may keep access open.
    if (accessResolutionStatus !== "allowed") setAccessResolutionStatus("loading");
    setAccessResolutionError(null);
    try {
      const resolved = await resolveAccessWithResumeRetry(accessProfile?.empresa_id || getSelectedNextOSEmpresaId());
      return generation === authGenerationRef.current ? applyAccessResolution(resolved) : null;
    } catch (error) {
      if (generation === authGenerationRef.current) applyAccessFailure(error);
      return null;
    } finally {
      if (accessRefreshPendingRef.current === generation) accessRefreshPendingRef.current = null;
    }
  }, [accessProfile, accessResolutionStatus, applyAccessFailure, applyAccessResolution, isAuthenticated]);

  const switchWorkspace = useCallback(async (empresaId) => {
    const target = workspaces.find((item) => item.empresaId === String(empresaId || ""));
    if (!isAuthenticated || !target || target.empresaId === accessProfile?.empresa_id || switchingWorkspace || workspaceSwitchPendingRef.current) return accessProfile;
    const generation = ++authGenerationRef.current;
    accessRefreshPendingRef.current = null;
    workspaceSwitchPendingRef.current = true;
    setSwitchingWorkspace(true);
    setAccessResolutionStatus("loading");
    setAccessResolutionError(null);
    setCurrentAccessProfile(null);
    setAccessProfile(null);
    clearAIHistorySession();
    setSelectedNextOSEmpresaId(target.empresaId);
    try {
      const resolved = await resolveAccessWithResumeRetry(target.empresaId);
      return generation === authGenerationRef.current ? applyAccessResolution(resolved) : null;
    } catch (error) {
      if (generation === authGenerationRef.current) applyAccessFailure(error);
      return null;
    } finally {
      if (generation === authGenerationRef.current) { workspaceSwitchPendingRef.current = false; setSwitchingWorkspace(false); }
    }
  }, [accessProfile, applyAccessFailure, applyAccessResolution, isAuthenticated, switchingWorkspace, workspaces]);

  // Após 500/rede no carregamento inicial, recuperar sem exigir logout ou
  // repetidos cliques no iPhone. O limite evita carga infinita num backend em
  // manutenção. Estados explicitamente negados nunca recebem este retry.
  useEffect(() => {
    if (!isAuthenticated || accessResolutionStatus === "allowed" || accessResolutionStatus === "denied") {
      accessRecoveryCountRef.current = 0;
      return;
    }
    if (accessResolutionStatus !== "backend_error" || accessRecoveryCountRef.current >= 3) return;
    const count = accessRecoveryCountRef.current++;
    const timeout = setTimeout(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refreshAccess();
    }, [5000, 12000, 25000][count]);
    return () => clearTimeout(timeout);
  }, [isAuthenticated, accessResolutionStatus, refreshAccess]);

  useEffect(() => {
    if (!isAuthenticated || !["allowed", "backend_error"].includes(accessResolutionStatus)) return;
    const recoverOnResume = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const now = Date.now();
      if (accessResolutionStatus === "allowed" && now - lastResumeRefreshRef.current < 10_000) return;
      lastResumeRefreshRef.current = now;
      void refreshAccess();
    };
    const interval = accessResolutionStatus === "allowed" ? window.setInterval(recoverOnResume, 60_000) : null;
    document.addEventListener("visibilitychange", recoverOnResume);
    window.addEventListener("online", recoverOnResume);
    window.addEventListener("pageshow", recoverOnResume);
    return () => {
      if (interval !== null) window.clearInterval(interval);
      document.removeEventListener("visibilitychange", recoverOnResume);
      window.removeEventListener("online", recoverOnResume);
      window.removeEventListener("pageshow", recoverOnResume);
    };
  }, [isAuthenticated, accessResolutionStatus, refreshAccess]);

  const value = useMemo(() => ({
    user, accessProfile, accessReason, policy, nativeAdmin, nativeCapabilities, workspaces, switchingWorkspace, switchWorkspace,
    papel: accessProfile?.papel || null,
    empresaId: accessProfile?.empresa_id || "",
    empresaNome: accessProfile?.empresa_nome || "",
    empresaPlano: accessProfile?.empresa_plano || "",
    empresaIsPlataforma: accessProfile?.empresa_is_plataforma === true,
    billingRecoveryOnly: accessProfile?.empresa_billing_recovery_only === true,
    onboardingStatus: accessProfile?.empresa_onboarding_status || "",
    onboardingStartedAt: accessProfile?.empresa_onboarding_iniciado_em || "",
    onboardingCompletedAt: accessProfile?.empresa_onboarding_concluido_em || "",
    onboardingSkippedAt: accessProfile?.empresa_onboarding_ignorado_em || "",
    isPlatformAdmin: accessProfile?.isAdmin === true && accessProfile?.empresa_is_plataforma === true,
    effectiveModules: getEffectiveModules(accessProfile),
    categoriasResponsabilidade: accessProfile?.categoriasResponsabilidade || [],
    isAdmin: accessProfile?.isAdmin === true,
    isAuthenticated, isLoadingAuth, isLoadingPublicSettings: false, authChecked, authError,
    accessResolutionStatus, accessResolutionError,
    logout, navigateToLogin, checkUserAuth, checkAppState: checkUserAuth, refreshAccess,
    canAccessModule: (module) => profileCanAccessModule(accessProfile, module),
    canPerform: (action, resource) => profileCanPerform(accessProfile, action, resource),
  }), [user, accessProfile, accessReason, policy, nativeAdmin, nativeCapabilities, workspaces, switchingWorkspace, switchWorkspace, isAuthenticated, isLoadingAuth, authChecked, authError, accessResolutionStatus, accessResolutionError, logout, navigateToLogin, checkUserAuth, refreshAccess]);

  return (
    <AuthContext.Provider value={value}>
      {nativeLogout ? (
        <main className="fixed inset-0 grid place-items-center bg-background text-foreground" aria-busy={nativeLogout === "pending"}>
          {nativeLogout === "error" && (
            <div className="space-y-4 p-6 text-center" role="alert">
              <p>Não foi possível confirmar a saída.</p>
              <button type="button" onClick={() => logout(true)} className="rounded-lg border px-4 py-2">Tentar novamente</button>
            </div>
          )}
        </main>
      ) : children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};