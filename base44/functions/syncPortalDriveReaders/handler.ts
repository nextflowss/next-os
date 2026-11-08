import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { getCompanyGoogleAccess } from "../../shared/google-workspace.ts";

const DRIVE_API = "https://www.googleapis.com/drive/v3";

type Dependencies = {
  createClient?: typeof createClientFromRequest;
  getGoogleAccess?: typeof getCompanyGoogleAccess;
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

function text(value: unknown, max = 240) {
  return String(value ?? "").trim().slice(0, max);
}

async function ensureAnyoneReader(folderId: string, accessToken: string, fetchImpl: typeof fetch) {
  const params = new URLSearchParams({
    fields: "permissions(id,type,role,allowFileDiscovery)",
    supportsAllDrives: "true",
  });
  const listResponse = await fetchImpl(
    `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?${params}`,
    { headers: { authorization: `Bearer ${accessToken}` } },
  );
  if (!listResponse.ok) throw new Error("PERMISSION_LOOKUP_FAILED");

  const data = await listResponse.json().catch(() => ({}));
  const permissions = Array.isArray(data?.permissions) ? data.permissions : [];
  const existing = permissions.find((permission: any) => permission?.type === "anyone");

  if (existing?.role === "reader" && existing.allowFileDiscovery !== true) {
    return "already_reader";
  }

  if (existing?.id) {
    const patchParams = new URLSearchParams({ supportsAllDrives: "true" });
    const patchResponse = await fetchImpl(
      `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions/${encodeURIComponent(existing.id)}?${patchParams}`,
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ role: "reader", allowFileDiscovery: false }),
      },
    );
    if (!patchResponse.ok) throw new Error("PERMISSION_UPDATE_FAILED");
    return "updated_reader";
  }

  const createParams = new URLSearchParams({ supportsAllDrives: "true" });
  const createResponse = await fetchImpl(
    `${DRIVE_API}/files/${encodeURIComponent(folderId)}/permissions?${createParams}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ type: "anyone", role: "reader", allowFileDiscovery: false }),
    },
  );
  if (!createResponse.ok) throw new Error("PERMISSION_CREATE_FAILED");
  return "created_reader";
}

export async function handleRequest(request: Request, dependencies: Dependencies = {}) {
  const createClient = dependencies.createClient || createClientFromRequest;
  const base44 = createClient(request);
  try {
    const user = await base44.auth.me();
    if (!user || String(user.role || "").toLowerCase() !== "admin") {
      return Response.json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    if (!["scheduled_portal_drive_readers", "manual_portal_drive_readers"].includes(String(body?.mode || ""))) {
      return Response.json({ error: "Invalid sync mode.", code: "INVALID_MODE" }, { status: 400 });
    }

    const entities = base44.asServiceRole.entities;
    const fetchImpl = dependencies.fetchImpl || fetch;
    const getGoogleAccess = dependencies.getGoogleAccess || getCompanyGoogleAccess;
    const activeClients = await entities.Cliente.filter({ status: "ativo" }, "nome", 1000).catch(() => []);

    const clients = (Array.isArray(activeClients) ? activeClients : [])
      .filter((client: any) => client?.arquivado !== true && text(client?.id, 120) && text(client?.empresa_id, 120));

    const accessByCompany = new Map<string, Promise<string>>();
    const folderOwners = new Map<string, { empresaId: string; clientId: string; cycleId: string }>();

    for (const client of clients) {
      const empresaId = text(client.empresa_id, 120);
      const clientId = text(client.id, 120);
      const cycles = await entities.CicloMensal
        .filter({ empresa_id: empresaId, cliente_id: clientId }, "-mes_referencia", 500)
        .catch(() => []);

      for (const cycle of Array.isArray(cycles) ? cycles : []) {
        if (String(cycle?.status_do_ciclo || "") === "cancelado") continue;
        const folderId = text(cycle?.driveProjetosFolderId, 300);
        if (!folderId) continue;
        folderOwners.set(folderId, {
          empresaId,
          clientId,
          cycleId: text(cycle?.id, 120),
        });
      }
    }

    const results: any[] = [];
    for (const [folderId, owner] of folderOwners.entries()) {
      try {
        if (!accessByCompany.has(owner.empresaId)) {
          accessByCompany.set(owner.empresaId, (async () => {
            const google = await getGoogleAccess({
              entities,
              empresaId: owner.empresaId,
              requireService: "drive",
              fetchImpl,
            });
            return google.accessToken;
          })());
        }
        const accessToken = await accessByCompany.get(owner.empresaId)!;
        const status = await ensureAnyoneReader(folderId, accessToken, fetchImpl);
        results.push({ folderId, ...owner, status });
      } catch (error: any) {
        results.push({
          folderId,
          ...owner,
          status: "error",
          error: text(error?.code || error?.message || "SYNC_FAILED", 120),
        });
      }
    }

    const failed = results.filter((item) => item.status === "error").length;
    const changed = results.filter((item) => ["created_reader", "updated_reader"].includes(item.status)).length;
    const alreadyReader = results.filter((item) => item.status === "already_reader").length;

    return Response.json({
      ok: failed === 0,
      activeClients: clients.length,
      foldersChecked: results.length,
      changed,
      alreadyReader,
      failed,
      at: (dependencies.now?.() || new Date()).toISOString(),
      results,
    }, { headers: { "cache-control": "no-store" } });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
