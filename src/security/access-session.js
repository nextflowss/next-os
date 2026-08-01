import { canPerform } from "@/security/access-control";

let currentAccessProfile = null;

export function setCurrentAccessProfile(profile) {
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
