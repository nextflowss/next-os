import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { appParams } from "@/lib/app-params";
import { accessService } from "@/services/access/access.service";
import { canAccessModule as profileCanAccessModule, canPerform as profileCanPerform, getEffectiveModules, normalizeAccessProfile } from "@/security/access-control";
import { setCurrentAccessProfile } from "@/security/access-session";

const AuthContext = createContext(undefined);

function classifyAuthError(error) {
  const reason = error?.data?.extra_data?.reason || error?.response?.data?.extra_data?.reason;
  if (reason === "user_not_registered") return { type: "user_not_registered", message: "Usuário não registrado na Base44." };
  if (error?.status === 401 || error?.status === 403) return { type: "auth_required", message: "Autenticação necessária." };
  return { type: "unknown", message: error?.message || "Não foi possível validar a sessão." };
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [accessProfile, setAccessProfile] = useState(null);
  const [accessReason, setAccessReason] = useState("unauthenticated");
  const [policy, setPolicy] = useState(null);
  const [nativeAdmin, setNativeAdmin] = useState(false);
  const [nativeCapabilities, setNativeCapabilities] = useState({ invite: false, resend: false, removal: false });
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);
  const [authError, setAuthError] = useState(null);

  const checkUserAuth = useCallback(async () => {
    setIsLoadingAuth(true);
    setAuthError(null);
    try {
      const currentUser = await base44.auth.me();
      if (!currentUser) throw Object.assign(new Error("Sessão ausente."), { status: 401 });
      setUser(currentUser);
      setIsAuthenticated(true);
      const resolved = await accessService.resolveCurrentAccess();
      const normalized = resolved?.accessProfile ? normalizeAccessProfile(resolved.accessProfile) : null;
      setAccessProfile(normalized);
      setCurrentAccessProfile(normalized);
      setAccessReason(String(resolved?.reason || "profile_missing"));
      setPolicy(resolved?.policy || null);
      setNativeAdmin(resolved?.nativeAdmin === true);
      setNativeCapabilities({
        invite: resolved?.nativeInviteSupported === true,
        resend: resolved?.nativeResendSupported === true,
        removal: resolved?.nativeRemovalSupported === true,
      });
    } catch (error) {
      setUser(null);
      setAccessProfile(null);
      setCurrentAccessProfile(null);
      setIsAuthenticated(false);
      setAccessReason("unauthenticated");
      setAuthError(classifyAuthError(error));
    } finally {
      setAuthChecked(true);
      setIsLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    if (appParams.token) void checkUserAuth();
    else {
      setAuthChecked(true);
      setIsLoadingAuth(false);
    }
  }, [checkUserAuth]);

  const logout = useCallback((shouldRedirect = true) => {
    setUser(null);
    setAccessProfile(null);
    setCurrentAccessProfile(null);
    setIsAuthenticated(false);
    setAccessReason("unauthenticated");
    base44.auth.logout(shouldRedirect ? "/" : undefined);
  }, []);

  const navigateToLogin = useCallback(() => base44.auth.redirectToLogin(window.location.href), []);
  const refreshAccess = useCallback(async () => {
    if (!isAuthenticated) return null;
    try {
      const resolved = await accessService.resolveCurrentAccess();
      const normalized = resolved?.accessProfile ? normalizeAccessProfile(resolved.accessProfile) : null;
      setAccessProfile(normalized);
      setCurrentAccessProfile(normalized);
      setAccessReason(String(resolved?.reason || "profile_missing"));
      setPolicy(resolved?.policy || null);
      return normalized;
    } catch {
      setAccessProfile(null);
      setCurrentAccessProfile(null);
      setAccessReason("access_check_failed");
      setPolicy(null);
      return null;
    }
  }, [isAuthenticated]);

  const value = useMemo(() => ({
    user, accessProfile, accessReason, policy, nativeAdmin, nativeCapabilities,
    papel: accessProfile?.papel || null,
    effectiveModules: getEffectiveModules(accessProfile),
    categoriasResponsabilidade: accessProfile?.categoriasResponsabilidade || [],
    isAdmin: accessProfile?.isAdmin === true,
    isAuthenticated, isLoadingAuth, isLoadingPublicSettings: false, authChecked, authError,
    logout, navigateToLogin, checkUserAuth, checkAppState: checkUserAuth, refreshAccess,
    canAccessModule: (module) => profileCanAccessModule(accessProfile, module),
    canPerform: (action, resource) => profileCanPerform(accessProfile, action, resource),
  }), [user, accessProfile, accessReason, policy, nativeAdmin, nativeCapabilities, isAuthenticated, isLoadingAuth, authChecked, authError, logout, navigateToLogin, checkUserAuth, refreshAccess]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};
