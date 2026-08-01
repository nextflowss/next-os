const EMPTY_PROFILE = Object.freeze({ effectiveModules: [], permissions: {} });

export function getEffectiveModules(accessProfile) {
  return Array.isArray(accessProfile?.effectiveModules)
    ? [...new Set(accessProfile.effectiveModules.map(String))]
    : [];
}

export function canAccessModule(accessProfile, module) {
  return accessProfile?.status === "ativo" && getEffectiveModules(accessProfile).includes(module);
}

export function canPerform(accessProfile, action, resource) {
  if (accessProfile?.status !== "ativo") return false;
  const allowed = accessProfile?.permissions?.[resource];
  return Array.isArray(allowed) && allowed.includes(action);
}

export function normalizeAccessProfile(accessProfile) {
  if (!accessProfile || typeof accessProfile !== "object") return EMPTY_PROFILE;
  return {
    ...accessProfile,
    effectiveModules: getEffectiveModules(accessProfile),
    permissions: accessProfile.permissions && typeof accessProfile.permissions === "object"
      ? accessProfile.permissions
      : {},
  };
}
