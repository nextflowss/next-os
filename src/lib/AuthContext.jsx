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

function isTransientAccessError(error) {
  const status = accessErrorStatus(error);
  return status === 0 || status === 408 || status === 429 || status === 502 || status === 503 || status === 504 || status >= 500;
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
  const [nativeCapabilities, setNativeCapabilities] = useState({ invite: false, resend: false, removal: false });
  const [workspaces, setWorkspaces] = useState([]);
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [accessResolutionStatus, setAccessResolutionStatus] = useState("idle");
  const [accessResolutionError, setAccessResolutionError] = useState(null);
  const accessRecoveryCountRef = useRef(0);
  const accessRefreshPendingRef = useRef(false);

  const applyAccessResolution = useCallback((resolved) => {
    const normalized = resolved?.accessProfile ? normalizeAccessProfile(resolved.accessProfile) : null;
    const billingRecovery = resolved?.reason === "billing_recovery"
      && normalized?.empresa_billing_recovery_only === true
      && normalized?.isAdmin === true;
    const allowed = (resolved?.allowed === true || billingRecovery) && normalized?.status === "ativo";
    setAccessProfile(normalized);
    setCurrentAccessProfile(allowed ? normalized : null);
    setAccessReason(String(resolved?.reason || "profile_missing"));
    setPolicy(resolved?.policy || null);
    setNativeAdmin(resolved?.nativeAdmin === true);
    setNativeCapabilities({
      invite: resolved?.nativeInviteSupported === true,
      resend: resolved?.nativeResendSupported === true,
      removal: resolved?.nativeRemovalSupported === true,
    });
    setAccessResolutionStatus(allowed ? "allowed" : "denied");
    setAccessResolutionError(null);
    return allowed ? normalized : null;
  }, []);

  const applyAccessFailure = useCallback((error) => {
    const failure = backendAccessError(error);
    setAccessProfile(null);
    setCurrentAccessProfile(null);
    setAccessReason(failure.reason);
    setPolicy(null);
    setNativeAdmin(false);
    setNativeCapabilities({ invite: false, resend: false, removal: false });
    setAccessResolutionStatus(failure.status);
    setAccessResolutionError(failure.error);
  }, []);

  const checkUserAuth = useCallback(async () => {
    setIsLoadingAuth(true);
    setAuthError(null);
    setAccessResolutionStatus("loading");
    setAccessResolutionError(null);
    try {
      const currentUser = await base44.auth.me();
      if (!currentUser) throw Object.assign(new Error("Sessão ausente."), { status: 401 });
      setUser(currentUser);
      setIsAuthenticated(true);
      try {
        const availableWorkspaces = await accessService.listMyWorkspaces();
        setWorkspaces(availableWorkspaces);
        const savedEmpresaId = getSelectedNextOSEmpresaId();
        const selected = availableWorkspaces.find((item) => item.empresaId === savedEmpresaId)?.empresaId
          || availableWorkspaces[0]?.empresaId
          || "";
        if (selected) setSelectedNextOSEmpresaId(selected);
        applyAccessResolution(await resolveAccessWithResumeRetry(selected));
      } catch (error) {
        applyAccessFailure(error);
      }
    } catch (error) {
      setUser(null);
      setAccessProfile(null);
      setCurrentAccessProfile(null);
      setIsAuthenticated(false);
      setAccessReason("unauthenticated");
      setAccessResolutionStatus("idle");
      setAccessResolutionError(null);
      setAuthError(classifyAuthError(error));
    } finally {
      setAuthChecked(true);
      setIsLoadingAuth(false);
    }
  }, [applyAccessFailure, applyAccessResolution]);

  useEffect(() => {
    if (appParams.token) void checkUserAuth();
    else {
      setAuthChecked(true);
      setIsLoadingAuth(false);
      setAccessResolutionStatus("idle");
    }
  }, [checkUserAuth]);

  const logout = useCallback((shouldRedirect = true) => {
    clearAIHistorySession();
    setUser(null);
    setAccessProfile(null);
    setCurrentAccessProfile(null);
    setIsAuthenticated(false);
    setAccessReason("unauthenticated");
    setPolicy(null);
    setNativeAdmin(false);
    setNativeCapabilities({ invite: false, resend: false, removal: false });
    setAccessResolutionStatus("idle");
    setAccessResolutionError(null);
    setAuthError(null);
    base44.auth.logout(shouldRedirect ? "/entrar" : undefined);
  }, []);

  const navigateToLogin = useCallback(() => base44.auth.redirectToLogin(window.location.href), []);
  const refreshAccess = useCallback(async () => {
    if (!isAuthenticated || accessRefreshPendingRef.current) return null;
    accessRefreshPendingRef.current = true;
    // Nunca liberar um perfil que ainda não foi confirmado no backend.
    if (accessResolutionStatus !== "allowed") setAccessResolutionStatus("loading");
    setAccessResolutionError(null);
    try {
      return applyAccessResolution(await resolveAccessWithResumeRetry(accessProfile?.empresa_id || getSelectedNextOSEmpresaId()));
    } catch (error) {
      const resumeAuthRace = [401, 403].includes(accessErrorStatus(error));
      if (accessProfile?.status === "ativo" && (isTransientAccessError(error) || resumeAuthRace)) {
        setAccessResolutionStatus("allowed");
        setAccessResolutionError({ type: "temporary_network", message: "Conexão retomando. Seu acesso foi preservado." });
        return accessProfile;
      }
      applyAccessFailure(error);
      return null;
    } finally {
      accessRefreshPendingRef.current = false;
    }
  }, [accessProfile, accessResolutionStatus, applyAccessFailure, applyAccessResolution, isAuthenticated]);

  const switchWorkspace = useCallback(async (empresaId) => {
    const target = workspaces.find((item) => item.empresaId === String(empresaId || ""));
    if (!target || target.empresaId === accessProfile?.empresa_id || switchingWorkspace) return accessProfile;
    setSwitchingWorkspace(true);
    setAccessResolutionStatus("loading");
    setAccessResolutionError(null);
    setCurrentAccessProfile(null);
    setAccessProfile(null);
    clearAIHistorySession();
    setSelectedNextOSEmpresaId(target.empresaId);
    try {
      const resolved = await resolveAccessWithResumeRetry(target.empresaId);
      return applyAccessResolution(resolved);
    } catch (error) {
      applyAccessFailure(error);
      return null;
    } finally {
      setSwitchingWorkspace(false);
    }
  }, [accessProfile, applyAccessFailure, applyAccessResolution, switchingWorkspace, workspaces]);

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
    if (!isAuthenticated || accessResolutionStatus !== "backend_error") return;
    const recoverOnResume = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refreshAccess();
    };
    document.addEventListener("visibilitychange", recoverOnResume);
    window.addEventListener("online", recoverOnResume);
    window.addEventListener("pageshow", recoverOnResume);
    return () => {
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

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};