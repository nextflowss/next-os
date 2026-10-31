import { accessService, authorizedDataService } from "@/services/access/access.service";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

const EXPORT_RESOURCES = [
  "Cliente", "Contrato", "Catalogo", "Projeto", "CicloMensal", "Tarefa", "Agenda", "PecaConteudo", "Financeiro", "Patrimonio",
  "SimulacaoDivisao", "Trabalho", "MidiaPortfolio", "ConversaIA", "MensagemIA", "RoteiroGeracao",
];

function safeExportError(error) {
  return {
    code: String(error?.code || "READ_FAILED"),
    message: String(error?.message || "Não foi possível exportar este recurso.").slice(0, 300),
  };
}

export async function buildWorkspaceExport({ empresaId = "", empresaNome = "" } = {}) {
  const resources = {};
  const errors = {};
  const potentiallyTruncated = [];
  for (let offset = 0; offset < EXPORT_RESOURCES.length; offset += 10) {
    const batch = EXPORT_RESOURCES.slice(offset, offset + 10);
    const result = await authorizedDataService.listResourcesPartial(batch);
    Object.assign(resources, result?.resources || {});
    for (const [resource, error] of Object.entries(result?.errors || {})) errors[resource] = safeExportError(error);
  }
  try {
    const access = await accessService.listProfiles();
    resources.UsuarioAcesso = Array.isArray(access?.profiles) ? access.profiles : [];
  } catch (error) {
    errors.UsuarioAcesso = safeExportError(error);
  }
  for (const [resource, rows] of Object.entries(resources)) {
    if (Array.isArray(rows) && rows.length >= 500) potentiallyTruncated.push(resource);
  }
  return {
    format: "nextos-workspace-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    workspace: { empresaId: String(empresaId || ""), nome: String(empresaNome || "") },
    scope: {
      resourcesRequested: [...EXPORT_RESOURCES, "UsuarioAcesso"],
      resourcesExported: Object.keys(resources),
      resourcesUnavailable: Object.keys(errors),
      potentiallyTruncated,
      complete: Object.keys(errors).length === 0 && potentiallyTruncated.length === 0,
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
