export function cycleDeliverablesHref(cycleId) {
  const id = String(cycleId || "").trim();
  if (!id) return "/os/pecas";
  return `/os/pecas?ciclo=${encodeURIComponent(id)}&abrir=grupo`;
}

export function cycleBundleKey(cycleId) {
  const id = String(cycleId || "").trim();
  return id ? `cycle:${id}` : "";
}

export function shouldAutoOpenCycleBundle(searchParams) {
  return Boolean(searchParams?.get("ciclo") && searchParams?.get("abrir") === "grupo");
}

export function clearCycleBundleDeepLink(searchParams) {
  const next = new URLSearchParams(searchParams);
  next.delete("ciclo");
  next.delete("abrir");
  return next;
}
