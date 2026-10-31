import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

const EXPORT_RESOURCES = [
  "Empresa", "AppConfig", "UsuarioAcesso", "Cliente", "Catalogo", "Contrato", "ContratoDocumento",
  "ContratoAceiteEletronico", "Projeto", "CicloMensal", "Tarefa", "ApontamentoHora",
  "Agenda", "PecaConteudo", "Financeiro", "Patrimonio", "SimulacaoDivisao", "Trabalho",
  "MidiaPortfolio", "ConversaIA", "MensagemIA", "RoteiroGeracao", "SocialChannel",
  "SocialPublication", "SolicitacaoSaaS",
];

const EXPORT_PAGE_SIZE = 200;
const EXPORT_MAX_PAGES_PER_RESOURCE = 100;

function safeExportError(error) {
  return {
    code: String(error?.code || "READ_FAILED"),
    message: String(error?.message || "Não foi possível exportar este recurso.").slice(0, 300),
  };
}

async function exportResource(resource) {
  const rows = [];
  let cursor = "";
  for (let pageIndex = 0; pageIndex < EXPORT_MAX_PAGES_PER_RESOURCE; pageIndex += 1) {
    const page = await invokeNextOSBackendFunction("manageNextOSAccess", {
      operation: "export_workspace_page",
      resource,
      limit: EXPORT_PAGE_SIZE,
      ...(cursor ? { cursor } : {}),
    });
    const items = Array.isArray(page?.items) ? page.items : [];
    rows.push(...items);

    if (page?.legacyTruncated === true) {
      return { rows, incomplete: true, reason: "legacy_page_limit" };
    }
    if (page?.hasMore !== true) return { rows, incomplete: false, reason: "" };
    cursor = String(page?.nextCursor || "");
    if (!cursor) return { rows, incomplete: true, reason: "missing_cursor" };
  }
  return { rows, incomplete: true, reason: "page_limit" };
}

export async function buildWorkspaceExport({ empresaId = "", empresaNome = "" } = {}) {
  const resources = {};
  const errors = {};
  const incompleteResources = [];

  for (const resource of EXPORT_RESOURCES) {
    try {
      const result = await exportResource(resource);
      resources[resource] = result.rows;
      if (result.incomplete) incompleteResources.push({ resource, reason: result.reason });
    } catch (error) {
      errors[resource] = safeExportError(error);
    }
  }

  return {
    format: "nextos-workspace-export",
    version: 2,
    exportedAt: new Date().toISOString(),
    workspace: { empresaId: String(empresaId || ""), nome: String(empresaNome || "") },
    security: {
      credentialsExcluded: [
        "GoogleConnection", "SocialConnection", "WhatsAppConnection", "ClientPortalCredential",
        "WebPushSubscription", "WhatsAppPendingCommand", "AIJob", "EventoSistema", "RegistroIA",
      ],
      redactedFieldClasses: ["token", "secret", "ciphertext", "cipher", "password", "senha", "credential", "session_hash", "ip_hash"],
      note: "Credenciais, tokens, segredos de integração e logs internos não fazem parte da portabilidade. Campos de segurança presentes em registros de negócio são removidos no servidor.",
    },
    scope: {
      resourcesRequested: EXPORT_RESOURCES,
      resourcesExported: Object.keys(resources),
      resourcesUnavailable: Object.keys(errors),
      incompleteResources,
      potentiallyTruncated: incompleteResources.map((item) => item.resource),
      complete: Object.keys(errors).length === 0 && incompleteResources.length === 0,
    },
    errors,
    resources,
  };
}

export function downloadWorkspaceExport(payload, empresaNome = "workspace") {
  const slug = String(empresaNome || "workspace")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace";
  const date = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `nextos-${slug}-dados-${date}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

async function accessInvoke(payload) {
  return invokeNextOSBackendFunction("manageNextOSAccess", payload);
}

export const workspaceSaaSService = {
  async listRequests() {
    const result = await accessInvoke({ operation: "list_my_saas_requests" });
    return Array.isArray(result?.requests) ? result.requests : [];
  },
  async createRequest(payload) {
    const result = await accessInvoke({ operation: "create_saas_request", ...payload });
    return { request: result?.request || null, alreadyOpen: result?.alreadyOpen === true };
  },
};
