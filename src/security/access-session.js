import { canPerform } from "@/security/access-control";
import { resetOperationalCacheForAccess } from "@/services/access/operational-cache";

let currentAccessProfile = null;
const ACTIVE_EMPRESA_KEY = "nextos_active_empresa_id";

export function getSelectedNextOSEmpresaId() {
  try { return String(localStorage.getItem(ACTIVE_EMPRESA_KEY) || ""); } catch { return ""; }
}

export function setSelectedNextOSEmpresaId(empresaId) {
  const value = String(empresaId || "").trim();
  try {
    if (value) localStorage.setItem(ACTIVE_EMPRESA_KEY, value);
    else localStorage.removeItem(ACTIVE_EMPRESA_KEY);
  } catch {}
  return value;
}

export function setCurrentAccessProfile(profile) {
  resetOperationalCacheForAccess(profile);
  currentAccessProfile = profile || null;
}

export function getCurrentAccessProfile() {
  return currentAccessProfile;
}

export function hasNextOSAccessSession() {
  return currentAccessProfile?.status === "ativo";
}

export function assertCurrentPermission(action, resource) {
  if (!canPerform(currentAccessProfile, action, resource)) {
    const error = new Error("Acesso negado.");
    // @ts-expect-error Application errors expose a stable code to callers.
    error.code = "FORBIDDEN";
    throw error;
  }
}
