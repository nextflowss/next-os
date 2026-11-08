import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { getCompanyGoogleAccess } from "../../shared/google-workspace.ts";

const KEY = "nextos-repair-20261108-9f3c7a1b5d2e";
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const clean = (v, n = 240) => String(v ?? "").trim().slice(0, n);

async function ensureReader(folderId, token) {
  const qs = new URLSearchParams({ fields: "permissions(id,type,role,allowFileDiscovery)", supportsAllDrives: "true" });
  const lr = await fetch(`${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?${qs}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const ld = await lr.json().catch(() => ({}));
  if (!lr.ok) return { status: "error", step: "list", http: lr.status, reason: clean(ld?.error?.errors?.[0]?.reason || ld?.error?.status || ld?.error?.message) };
  const p = (Array.isArray(ld?.permissions) ? ld.permissions : []).find((x) => x?.type === "anyone");
  if (p?.role === "reader" && p?.allowFileDiscovery !== true) return { status: "already_reader" };
  if (p?.id) {
    const pr = await fetch(`${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions/${encodeURIComponent(p.id)}?supportsAllDrives=true`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ role: "reader", allowFileDiscovery: false }),
    });
    const pd = await pr.json().catch(() => ({}));
    return pr.ok ? { status: "updated_reader" } : { status: "error", step: "patch", http: pr.status, reason: clean(pd?.error?.errors?.[0]?.reason || pd?.error?.status || pd?.error?.message) };
  }
  const cr = await fetch(`${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?supportsAllDrives=true`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ type: "anyone", role: "reader", allowFileDiscovery: false }),
  });
  const cd = await cr.json().catch(() => ({}));
  return cr.ok ? { status: "created_reader" } : { status: "error", step: "create", http: cr.status, reason: clean(cd?.error?.errors?.[0]?.reason || cd?.error?.status || cd?.error?.message) };
}

export default async function(request) {
  const base44 = createClientFromRequest(request);
  try {
    const body = await request.json().catch(() => ({}));
    if (body?.key !== KEY) return Response.json({ error: "forbidden" }, { status: 403 });
    const entities = base44.asServiceRole.entities;
    const clients = await entities.Cliente.filter({ status: "ativo" }, "nome", 1000).catch(() => []);
    const folders = new Map();
    for (const c of Array.isArray(clients) ? clients : []) {
      if (c?.arquivado === true || !c?.id || !c?.empresa_id) continue;
      const cycles = await entities.CicloMensal.filter({ empresa_id: c.empresa_id, cliente_id: c.id }, "-mes_referencia", 500).catch(() => []);
      for (const cy of Array.isArray(cycles) ? cycles : []) {
        if (String(cy?.status_do_ciclo || "") === "cancelado") continue;
        const folderId = clean(cy?.driveProjetosFolderId, 300);
        if (folderId) folders.set(folderId, { empresaId: clean(c.empresa_id,120), clientId: clean(c.id,120), cycleId: clean(cy?.id,120) });
      }
    }
    const access = new Map();
    const results = [];
    for (const [folderId, owner] of folders) {
      try {
        if (!access.has(owner.empresaId)) {
          access.set(owner.empresaId, (async () => (await getCompanyGoogleAccess({ entities, empresaId: owner.empresaId, requireService: "drive" })).accessToken)());
        }
        const token = await access.get(owner.empresaId);
        results.push({ folderId, ...owner, ...(await ensureReader(folderId, token)) });
      } catch (e) {
        results.push({ folderId, ...owner, status: "error", step: "access", reason: clean(e?.code || e?.message || "access_failed") });
      }
    }
    return Response.json({
      ok: results.every((x) => x.status !== "error"),
      activeClients: (Array.isArray(clients) ? clients : []).filter((c) => c?.arquivado !== true).length,
      foldersChecked: results.length,
      changed: results.filter((x) => ["created_reader","updated_reader"].includes(x.status)).length,
      alreadyReader: results.filter((x) => x.status === "already_reader").length,
      failed: results.filter((x) => x.status === "error").length,
      results,
    });
  } finally {
    base44.cleanup?.();
  }
}