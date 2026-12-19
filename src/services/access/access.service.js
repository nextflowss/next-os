import { Base44FunctionError, normalizeBase44FunctionError, unwrapBase44FunctionResponse } from "@/services/ai/aiResponse";
import { reconcileOperationalCache, getOperationalAccessScope } from "./operational-cache";
import { appParams } from "@/lib/app-params";
import { makeBatchPlan, confirmAtomicBatch, moneyCents } from "@/features/os/financeiro/batchSettlement";

const clientArchiveId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(value);

function requireClientArchiveScope(empresaId, accessScope) {
  if (appParams.nativeSession !== true || !clientArchiveId(empresaId) ||
      !accessScope || accessScope !== getOperationalAccessScope()) {
    throw new Base44FunctionError("O acesso mudou. Selecione novamente a empresa e o cliente.", {
      status: 403, code: "CRM_ARCHIVE_SCOPE_CHANGED",
    });
  }
}

function requireRecords(value) {
  if (!Array.isArray(value)) {
    throw new Base44FunctionError("A consulta não retornou uma lista válida. Tente novamente.", {
      status: 503, code: "INVALID_DATA_RESPONSE",
    });
  }
  return value;
}
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

const backendAuditedRecords = new WeakSet();
const backendDeliveryGeneration = new WeakMap();

export function getAuthorizedDeliveryGeneration(record) {
  return record && typeof record === "object" ? backendDeliveryGeneration.get(record) || null : null;
}

let pendingListResourceReads = [];
let listResourceFlushScheduled = false;

function scheduleListResourceFlush() {
  if (listResourceFlushScheduled) return;
  listResourceFlushScheduled = true;
  queueMicrotask(async () => {
    listResourceFlushScheduled = false;
    const pending = pendingListResourceReads;
    pendingListResourceReads = [];
    if (!pending.length) return;

    const groups = [];
    for (const request of pending) {
      let group = groups.find((candidate) => (
        candidate.scopeKey === request.scopeKey && (candidate.resources.has(request.resource)
          ? candidate.requests.find((item) => item.resource === request.resource)?.sort === request.sort
          : candidate.resources.size < 10)
      ));
      if (!group) {
        group = { resources: new Set(), requests: [], scopeKey: request.scopeKey };
        groups.push(group);
      }
      group.resources.add(request.resource);
      group.requests.push(request);
    }

    await Promise.all(groups.map(async (group) => {
      const resources = [...group.resources];
      const sort = Object.fromEntries(group.requests.map((request) => [request.resource, request.sort]));
      const filters = Object.fromEntries(group.requests.filter((request) => request.cycleId)
        .map((request) => [request.resource, { ciclo_mensal_id: request.cycleId }]));
      try {
        const result = await invoke("nextosAuthorizedData", { operation: "list_resources", resources, sort, allow_partial: true,
          ...(Object.keys(filters).length ? { filters } : {}) });
        const rowsByResource = result?.resources || {};
        for (const request of group.requests) {
          const failure = result?.errors?.[request.resource];
          if (failure) request.reject(normalizeBase44FunctionError(failure));
          else {
            try { request.resolve(requireRecords(rowsByResource[request.resource])); }
            catch (error) { request.reject(error); }
          }
        }
      } catch (error) {
        for (const request of group.requests) request.reject(error);
      }
    }));
  });
}

function batchedListResource(resource, sort, cycleId = "", isolated = false) {
  return new Promise((resolve, reject) => {
    const scopeKey = cycleId ? `cycle:${cycleId}` : isolated ? `resource:${resource}` : "all";
    pendingListResourceReads.push({ resource, sort, cycleId, scopeKey, resolve, reject });
    scheduleListResourceFlush();
  });
}

export function wasAuditedByBackend(record) {
  return Boolean(record && typeof record === "object" && backendAuditedRecords.has(record));
}

async function invoke(functionName, payload) {
  try {
    return unwrapBase44FunctionResponse(await invokeNextOSBackendFunction(functionName, payload));
  } catch (error) {
    throw normalizeBase44FunctionError(error);
  }
}

export const accessService = {
  resolveCurrentAccess(empresaId = "") {
    return invoke("manageNextOSAccess", { operation: "resolve_current_access", ...(empresaId ? { empresaId } : {}) });
  },
  async listMyWorkspaces() {
    const result = await invoke("manageNextOSAccess", { operation: "list_my_workspaces" });
    return Array.isArray(result?.workspaces) ? result.workspaces : [];
  },
  listProfiles() {
    return invoke("manageNextOSAccess", { operation: "list_access_profiles" });
  },
  async setDisplayName(profileId, displayName, expectedRevision) {
    if (appParams.nativeSession !== true) throw new Base44FunctionError("A edição de nome de exibição depende do runtime nativo.", {
      status: 503, code: "NATIVE_DISPLAY_UNAVAILABLE",
    });
    return invoke("manageNextOSAccess", { operation: "set_access_display_name", profileId, displayName, expectedRevision });
  },
  async listResponsibleDirectory(resource) {
    const result = await invoke("manageNextOSAccess", { operation: "list_responsible_directory", resource });
    return result?.profiles || [];
  },
  createProfile(payload) {
    return invoke("manageNextOSAccess", { operation: "create_access_profile", ...payload });
  },
  updateProfile(id, payload) {
    return invoke("manageNextOSAccess", { operation: "update_access_profile", id, ...payload });
  },
  changeStatus(operation, id) {
    return invoke("manageNextOSAccess", { operation, id });
  },
  inviteNativeUser(id) {
    return invoke("manageNextOSAccess", { operation: "invite_native_user", id });
  },
  retryNativeInvite(id) {
    return invoke("manageNextOSAccess", { operation: "retry_native_invite", id });
  },
  removeNativeUser(id, confirmation) {
    return invoke("manageNextOSAccess", { operation: "remove_native_user", id, confirmation });
  },
};

export const authorizedDataService = {
  crmDuplicateMarker(empresaId, id, change = undefined) {
    if (appParams.nativeSession !== true) throw new Base44FunctionError("Marcação disponível apenas no servidor nativo.", {
      status: 503, code: "CRM_MARKER_NOT_READY",
    });
    return invoke("nextosAuthorizedData", {
      operation: change ? "set_crm_duplicate_marker" : "get_crm_duplicate_marker", empresaId, id,
      ...(change ? { value: change.value, commandId: change.commandId, expectedRevision: change.expectedRevision } : {}),
    });
  },
  async listResponsibleDirectory(resource) {
    return accessService.listResponsibleDirectory(resource);
  },
  async listResources(resources, sort = {}) {
    const result = await invoke("nextosAuthorizedData", { operation: "list_resources", resources, sort });
    const records = result?.resources || {};
    for (const resource of resources) requireRecords(records[resource]);
    return records;
  },
  // Telas com recursos opcionais não devem descartar o ciclo ou as tarefas
  // confirmados quando outra consulta falhar. Ausência de resposta não é [].
  async listResourcesPartial(resources, sort = {}) {
    // A mesma montagem de tela tambem pede recursos individuais pelos hooks.
    // Compartilhar o lote em andamento evita consultas duplicadas ao abrir/recarregar
    // Ciclos, Tarefas e Roteiros IA. Somente leituras simultaneas; sem cache entre tenants.
    const results = await Promise.allSettled(resources.map((resource) =>
      batchedListResource(resource, sort[resource] || "-created_date")));
    const confirmed = {};
    const errors = {};
    resources.forEach((resource, index) => {
      const result = results[index];
      if (result.status === "fulfilled") {
        confirmed[resource] = result.value;
      } else {
        const error = normalizeBase44FunctionError(result.reason);
        error.retryHandled = true;
        errors[resource] = error;
      }
    });
    return { resources: confirmed, errors };
  },
  async listResource(resource, sort = "-created_date", { isolated = false } = {}) {
    return batchedListResource(resource, sort, "", isolated);
  },
  async listResourceForCycle(resource, cycleId, sort = "-created_date") {
    if (!["Tarefa", "PecaConteudo", "Agenda", "RoteiroGeracao"].includes(resource)
      || !/^[a-zA-Z0-9_-]{1,100}$/.test(String(cycleId || ""))) {
      throw new Base44FunctionError("Filtro operacional inválido.", { status: 400, code: "INVALID_OPERATIONAL_FILTER" });
    }
    return batchedListResource(resource, sort, String(cycleId));
  },
  /** @param {{empresaId:string, accessScope:string, cycleId?:string}} selection */
  async listNativeRoteiroHistory({ empresaId, accessScope, cycleId }) {
    const assertScope = () => {
      if (appParams.nativeSession !== true || typeof empresaId !== "string" ||
          !/^[A-Za-z0-9_-]{1,120}$/.test(empresaId) || !accessScope ||
          getOperationalAccessScope() !== accessScope) {
        throw new Base44FunctionError("Não foi possível confirmar o acesso ao histórico.", {
          status: 403, code: "ROTEIRO_HISTORY_SCOPE_CHANGED",
        });
      }
    };
    assertScope();
    if (cycleId !== undefined && (typeof cycleId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(cycleId))) {
      throw new Base44FunctionError("Ciclo inválido.", { status: 400, code: "INVALID_OPERATIONAL_FILTER" });
    }
    const result = await invoke("nextosAuthorizedData", {
      operation: "list_resources", empresaId, resources: ["RoteiroGeracao"],
      sort: { RoteiroGeracao: "-gerado_em" },
      ...(cycleId ? { filters: { RoteiroGeracao: { ciclo_mensal_id: cycleId } } } : {}),
    });
    assertScope();
    return requireRecords(result?.resources?.RoteiroGeracao);
  },
  async listRelatedRecords(resource, field, value, sort = "-created_date") {
    const result = await invoke("nextosAuthorizedData", {
      operation: "list_related_records", resource, field, value, sort,
    });
    return requireRecords(result?.records);
  },
  async listFinancialSettlements(id) {
    const result = await invoke("nextosAuthorizedData", {
      operation: "list_financial_settlements", id,
    });
    return requireRecords(result?.settlements);
  },
  /** @param {{id:string, empresaId:string, commandId:string, data:Record<string,any>}} input */
  async settleFinancial({ id, empresaId, commandId, data }) {
    const scope = getOperationalAccessScope();
    const result = await invoke("nextosAuthorizedData", { operation: "settle_financial", id, empresaId, commandId, data });
    if (String(result?.record?.id || "") !== id || !result?.settlement?.id || String(result.settlement.baixa_id || "") !== commandId) {
      throw new Base44FunctionError("A baixa não foi confirmada. Repita somente com a mesma referência.", { status: 503, code: "MUTATION_UNCONFIRMED" });
    }
    if (appParams.nativeSession === true) {
      const movement = result.settlement;
      if (result.auditRecorded !== true || movement.financeiro_origem_id !== id ||
          !["parcial", "total"].includes(movement.baixa_tipo) ||
          moneyCents(movement.total_previsto) !== moneyCents(data.valor) ||
          movement.data_pagamento !== data.data_pagamento || movement.metodo_pagamento !== data.metodo_pagamento)
        throw new Base44FunctionError("A baixa nativa não foi confirmada. Preserve a referência.", { status: 503, code: "MUTATION_UNCONFIRMED" });
      backendAuditedRecords.add(result.record);
    }
    await reconcileOperationalCache("Financeiro", result.record, undefined, scope).catch(() => undefined);
    return result;
  },
  async settleFinancialBatch(input) {
    if (appParams.nativeSession !== true) throw new Error("Baixa atômica disponível apenas no servidor independente.");
    const scope = getOperationalAccessScope();
    const plan = makeBatchPlan(input.accounts, input.methods, input.date, input.batchId);
    const result = await invoke("nextosAuthorizedData", { operation: "settle_financial_batch", ...input });
    confirmAtomicBatch(plan, result);
    const latest = new Map();
    for (const line of result.results) latest.set(line.record.id, line.record);
    for (const record of latest.values()) {
      backendAuditedRecords.add(record);
      await reconcileOperationalCache("Financeiro", record, undefined, scope).catch(() => undefined);
    }
    return result;
  },
  async reverseFinancial({ id, empresaId, commandId, movementId, date }) {
    if (appParams.nativeSession !== true) throw new Error("Estorno atômico disponível apenas no servidor independente.");
    const scope = getOperationalAccessScope();
    const result = await invoke("nextosAuthorizedData", { operation: "reverse_financial", id, empresaId, commandId,
      data: { movementId, data_estorno: date } });
    const movement = result?.settlement;
    if (result?.record?.id !== id || result?.auditRecorded !== true || !movement?.id ||
        movement.baixa_id !== commandId || movement.financeiro_origem_id !== id || movement.baixa_tipo !== "estorno" ||
        movement.baixa_estorno_de_id !== movementId || movement.data_pagamento !== date) {
      throw new Base44FunctionError("O estorno não foi confirmado. Preserve a referência.", { status: 503, code: "MUTATION_UNCONFIRMED" });
    }
    backendAuditedRecords.add(result.record);
    await reconcileOperationalCache("Financeiro", result.record, undefined, scope).catch(() => undefined);
    return result;
  },
  async listTimeEntries({ taskId = "", month = "" } = {}) {
    const result = await invoke("nextosAuthorizedData", {
      operation: "list_time_entries",
      ...(taskId ? { taskId } : {}),
      ...(month ? { month } : {}),
    });
    return {
      records: requireRecords(result?.records),
      scope: result?.scope || { limit: 1000, potentiallyTruncated: false },
    };
  },
  async saveTimeEntry({ id = "", data = {}, commandId = "" } = {}) {
    const stableCommandId = commandId || `time-entry:${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    const result = await invoke("nextosAuthorizedData", {
      operation: "save_time_entry",
      ...(id ? { id } : {}),
      data,
      commandId: stableCommandId,
    });
    if (!result?.record?.id) throw new Base44FunctionError("O servidor não confirmou o apontamento.", {
      status: 503, code: "MUTATION_UNCONFIRMED",
    });
    return result.record;
  },
  async archiveTimeEntry(id, reason = "Apontamento removido pelo usuário.") {
    const commandId = `archive-time:${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    const result = await invoke("nextosAuthorizedData", {
      operation: "archive_time_entry",
      id,
      reason,
      commandId,
    });
    if (!result?.record?.id) throw new Base44FunctionError("O servidor não confirmou a remoção do apontamento.", {
      status: 503, code: "MUTATION_UNCONFIRMED",
    });
    return result.record;
  },
  async getProposalCompanyIdentity() {
    const result = await invoke("nextosAuthorizedData", { operation: "get_proposal_company_identity" });
    return result?.companyIdentity || {};
  },
  async getCompanyBranding() {
    const result = await invoke("nextosAuthorizedData", { operation: "get_company_branding" });
    return result?.companyBranding || {};
  },
  async listNativeArchivedClients({ empresaId, accessScope }) {
    requireClientArchiveScope(empresaId, accessScope);
    const result = await invoke("nextosAuthorizedData", {
      operation: "list_resources", empresaId, resources: ["Cliente"], sort: { Cliente: "-arquivado_em" },
    });
    requireClientArchiveScope(empresaId, accessScope);
    const rows = requireRecords(result?.resources?.Cliente);
    if (rows.some(row => !clientArchiveId(row?.id) || row.empresa_id !== empresaId)) {
      throw new Base44FunctionError("A consulta de clientes não confirmou a empresa selecionada.", {
        status: 503, code: "CRM_ARCHIVE_SCOPE_MISMATCH",
      });
    }
    // A visão de recuperação não precisa de CPF, endereço ou dados de contato.
    return rows.filter(row => row.arquivado === true).map(
      ({ id, nome, nome_fantasia, razao_social, arquivado_em }) => ({ id, nome, nome_fantasia, razao_social, arquivado_em })
    );
  },
  async archiveNativeClient({ id, empresaId, commandId, accessScope }) {
    requireClientArchiveScope(empresaId, accessScope);
    if (!clientArchiveId(id) || typeof commandId !== "string" ||
        !/^crm-archive:[A-Za-z0-9_-]{8,80}$/.test(commandId)) {
      throw new Base44FunctionError("Referência inválida de arquivamento.", { status: 400, code: "CRM_ARCHIVE_INVALID" });
    }
    const result = await invoke("nextosAuthorizedData", {
      operation: "command", resource: "Cliente", action: "archive", id, empresaId, commandId,
      data: { arquivado: true },
    });
    const record = result?.record;
    if (result?.auditRecorded !== true || record?.id !== id || record?.empresa_id !== empresaId || record?.arquivado !== true) {
      throw new Base44FunctionError("O servidor não confirmou o arquivamento. Tente novamente nesta janela.", {
        status: 503, code: "MUTATION_UNCONFIRMED",
      });
    }
    backendAuditedRecords.add(record);
    await reconcileOperationalCache("Cliente", record, undefined, accessScope).catch(() => undefined);
    return record;
  },
  async restoreNativeClient({ id, empresaId, commandId, accessScope }) {
    requireClientArchiveScope(empresaId, accessScope);
    if (!clientArchiveId(id) || typeof commandId !== "string" ||
        !/^crm-restore:[A-Za-z0-9_-]{8,80}$/.test(commandId)) {
      throw new Base44FunctionError("Referência inválida de restauração.", { status: 400, code: "CRM_RESTORE_INVALID" });
    }
    const result = await invoke("nextosAuthorizedData", {
      operation: "command", resource: "Cliente", action: "restore", id, empresaId, commandId,
      data: { arquivado: false },
    });
    const record = result?.record;
    if (result?.auditRecorded !== true || record?.id !== id || record?.empresa_id !== empresaId || record?.arquivado !== false) {
      throw new Base44FunctionError("O servidor não confirmou a restauração. Tente novamente nesta janela.", {
        status: 503, code: "MUTATION_UNCONFIRMED",
      });
    }
    backendAuditedRecords.add(record);
    await reconcileOperationalCache("Cliente", record, undefined, accessScope).catch(() => undefined);
    return record;
  },
  async nativeCatalogDraftMetadata({ id, empresaId, accessScope, command = undefined }) {
    const confirmScope = () => {
      if (appParams.nativeSession !== true || !empresaId || !accessScope || getOperationalAccessScope() !== accessScope) {
        throw new Base44FunctionError("A empresa ou o acesso mudou. Reabra o rascunho.", { status: 403, code: "CATALOG_DRAFT_SCOPE_CHANGED" });
      }
    };
    confirmScope();
    const result = await invoke("nextosAuthorizedData", { operation: command ? "update_catalog_draft_metadata" : "get_catalog_draft_metadata",
      empresaId, id, ...(command ? { commandId: command.id, expectedRevision: command.revision, data: command.data } : {}) });
    confirmScope();
    if (result?.record?.id !== id || typeof result.record.especificacao !== "string" ||
        typeof result.record.resumo_comercial !== "string" || typeof result.revision !== "string" ||
        !/^[1-9][0-9]{0,18}$/.test(result.revision) || (command && result.auditRecorded !== true)) {
      throw new Base44FunctionError("O Next OS não confirmou o rascunho.", { status: 503, code: "CATALOG_DRAFT_UNCONFIRMED" });
    }
    return result;
  },
  async getRecord(resource, id) {
    const result = await invoke("nextosAuthorizedData", { operation: "get_record", resource, id });
    if (!result?.record?.id) throw new Base44FunctionError("O registro não foi confirmado pela consulta.", {
      status: 503, code: "INVALID_DATA_RESPONSE",
    });
    return result.record;
  },
  async commitFinancialSplit(id) {
    return invoke("nextosAuthorizedData", { operation: "commit_financial_split", id });
  },
  async reconcileContractFinancialSchedule(contractId, installments, { manual = false, commandId = "", empresaId = "" } = {}) {
    if (appParams.nativeSession === true) {
      if (manual || !commandId) throw new Error("O cronograma exige revisão manual ou uma referência estável.");
      const result = await invoke("nextosAuthorizedData", { operation: "generate_contract_financial", contractId, commandId, ...(empresaId ? { empresaId } : {}) });
      if (result?.reconciled !== true || result?.auditRecorded !== true || result.commandId !== commandId || result.summary?.deleted !== 0 || result.summary?.closedPartial !== 0 || result.summary?.manualRequired !== false) throw new Base44FunctionError("A geração de cobranças não foi confirmada.", { status: 503, code: "MUTATION_UNCONFIRMED" });
      return result;
    }
    return invoke("nextosAuthorizedData", {
      operation: "reconcile_contract_financial",
      contractId,
      installments,
      manual,
    });
  },
  async command(resource, action, options = {}) {
    const writeAccessScope = getOperationalAccessScope();
    const result = await invoke("nextosAuthorizedData", {
      operation: "command", resource, action,
      ...(options.id ? { id: options.id } : {}),
      ...(options.data ? { data: options.data } : {}),
      ...(options.reason ? { reason: options.reason } : {}),
      ...(options.commandId ? { commandId: options.commandId } : {}),
      ...(options.expectedRevision ? { expectedRevision: options.expectedRevision } : {}),
    });
    const record = result?.record;
    if (!record?.id) throw new Base44FunctionError("O servidor não confirmou a alteração. Confira o registro antes de tentar novamente.", {
      status: 503, code: "MUTATION_UNCONFIRMED",
    });
    if (result?.auditRecorded === true) backendAuditedRecords.add(record);
    if (result?.deliveryGeneration && typeof result.deliveryGeneration === "object") {
      backendDeliveryGeneration.set(record, result.deliveryGeneration);
    }
    // Direct commands and hooks now share the same confirmed cache state.
    // A cache failure must never reclassify an already committed write as failed.
    await reconcileOperationalCache(resource, record, undefined, writeAccessScope).catch(() => undefined);
    return record;
  },
};