import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { getCompanyGoogleAccess } from "../../shared/google-workspace.ts";

const KEY = "nextos-repair-20261108-9f3c7a1b5d2e";
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const clean = (v, n = 300) => String(v ?? "").trim().slice(0, n);

const TARGETS = [
  { cycleId: "6ae2877f8e6cc5c87682c648", oldFolderId: "1fl_cKy4NsXPXQFZa23BixxYQRiDZ24Ib" },
  { cycleId: "6acfa83df8e1c66d03bc476d", oldFolderId: "1td9771ytuQQNmpGnhpCHHdkXVNDbVzZ1" },
  { cycleId: "6ab1487bb5b5e1638e5c28f9", oldFolderId: "1MvgY9pvHUrGNnQtyQEse9k217HJTrixN" },
  { cycleId: "6ae571c3b4c59df3bffb634a", oldFolderId: "1PXcXFgE8PVrqS2DyXdxMNuwMSIOO_K30" },
];

async function driveJson(url, init, token) {
  const headers = new Headers(init?.headers || {});
  headers.set("authorization", `Bearer ${token}`);
  if (init?.body) headers.set("content-type", "application/json");
  const response = await fetch(url, { ...init, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = clean(data?.error?.errors?.[0]?.reason || data?.error?.status || data?.error?.message, 180);
    throw new Error(`DRIVE_${response.status}:${reason}`);
  }
  return data;
}

async function ensureReader(folderId, token) {
  const params = new URLSearchParams({
    fields: "permissions(id,type,role,allowFileDiscovery)",
    supportsAllDrives: "true",
  });
  const data = await driveJson(
    `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?${params}`,
    { method: "GET" },
    token,
  );
  const permissions = Array.isArray(data?.permissions) ? data.permissions : [];
  const existing = permissions.find((p) => p?.type === "anyone");
  if (existing?.role === "reader" && existing?.allowFileDiscovery !== true) return "already_reader";

  if (existing?.id) {
    await driveJson(
      `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions/${encodeURIComponent(existing.id)}?supportsAllDrives=true`,
      { method: "PATCH", body: JSON.stringify({ role: "reader", allowFileDiscovery: false }) },
      token,
    );
    return "updated_reader";
  }

  await driveJson(
    `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?supportsAllDrives=true`,
    { method: "POST", body: JSON.stringify({ type: "anyone", role: "reader", allowFileDiscovery: false }) },
    token,
  );
  return "created_reader";
}

async function findMigrationFolder(parentId, cycleId, token) {
  const q = [
    `'${parentId.replaceAll("'", "\\'")}' in parents`,
    "trashed = false",
    `mimeType = '${FOLDER_MIME}'`,
    "appProperties has { key='nextos_portal_migration' and value='reader_v2' }",
    `appProperties has { key='nextos_cycle_id' and value='${cycleId.replaceAll("'", "\\'")}' }`,
  ].join(" and ");
  const params = new URLSearchParams({
    q,
    fields: "files(id,name,parents,appProperties,webViewLink)",
    pageSize: "20",
    spaces: "drive",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const data = await driveJson(`${DRIVE_API}/files?${params}`, { method: "GET" }, token);
  return Array.isArray(data?.files) ? data.files[0] || null : null;
}

async function createMigrationFolder(parentId, clientId, cycleId, token) {
  const params = new URLSearchParams({
    fields: "id,name,parents,appProperties,webViewLink",
    supportsAllDrives: "true",
  });
  return driveJson(
    `${DRIVE_API}/files?${params}`,
    {
      method: "POST",
      body: JSON.stringify({
        name: "03_SELECIONADOS_PORTAL_TMP",
        mimeType: FOLDER_MIME,
        parents: [parentId],
        appProperties: {
          nextos_client_id: clientId,
          nextos_cycle_id: cycleId,
          nextos_folder_role: "cycle_projects",
          nextos_structure_version: "8",
          nextos_portal_migration: "reader_v2",
        },
      }),
    },
    token,
  );
}

export default async function(request) {
  const base44 = createClientFromRequest(request);
  try {
    const body = await request.json().catch(() => ({}));
    if (body?.key !== KEY) return Response.json({ error: "forbidden" }, { status: 403 });
    if (body?.mode !== "prepare_legacy_selected_migration") {
      return Response.json({ error: "invalid_mode" }, { status: 400 });
    }

    const entities = base44.asServiceRole.entities;
    const accessByCompany = new Map();
    const results = [];

    for (const target of TARGETS) {
      const cycle = await entities.CicloMensal.get(target.cycleId).catch(() => null);
      if (!cycle || clean(cycle.driveProjetosFolderId) !== target.oldFolderId) {
        results.push({ ...target, status: "skipped_cycle_mismatch" });
        continue;
      }
      const client = await entities.Cliente.get(clean(cycle.cliente_id, 120)).catch(() => null);
      if (!client || String(client.status || "").toLowerCase() !== "ativo" || client?.arquivado === true) {
        results.push({ ...target, status: "skipped_client_inactive" });
        continue;
      }
      const empresaId = clean(cycle.empresa_id, 120);
      const clientId = clean(client.id, 120);
      const parentId = clean(cycle.driveFolderId, 300);
      if (!empresaId || !clientId || !parentId) {
        results.push({ ...target, status: "error", error: "missing_context" });
        continue;
      }

      try {
        if (!accessByCompany.has(empresaId)) {
          accessByCompany.set(empresaId, (async () => (await getCompanyGoogleAccess({
            entities,
            empresaId,
            requireService: "drive",
          })).accessToken)());
        }
        const token = await accessByCompany.get(empresaId);
        let folder = await findMigrationFolder(parentId, target.cycleId, token);
        let created = false;
        if (!folder) {
          folder = await createMigrationFolder(parentId, clientId, target.cycleId, token);
          created = true;
        }
        const reader = await ensureReader(clean(folder?.id), token);
        results.push({
          ...target,
          empresaId,
          clientId,
          parentId,
          newFolderId: clean(folder?.id),
          newFolderName: clean(folder?.name),
          created,
          reader,
          status: "ready",
        });
      } catch (error) {
        results.push({ ...target, status: "error", error: clean(error?.message || error, 240) });
      }
    }

    return Response.json({
      ok: results.every((x) => x.status === "ready" || x.status.startsWith("skipped_")),
      results,
    });
  } finally {
    base44.cleanup?.();
  }
}