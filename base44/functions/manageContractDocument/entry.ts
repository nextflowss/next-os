import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import {
  canAccessModule,
  normalizeRole,
  resolveAccessProfile,
} from "../_shared/nextos-access.ts";

export const CONTRACT_TEMPLATE_VERSION = "next_contract_v1";
export const COMPANY_CONFIG_KEY = "next_legal_contracting_party";

const OPERATIONS = new Set([
  "get_company_settings",
  "update_company_settings",
  "preview",
  "issue",
  "list_versions",
  "get_version",
  "record_download",
]);

const COMPANY_FIELDS = [
  "razao_social", "nome_fantasia", "cpf_cnpj", "endereco", "numero",
  "complemento", "bairro", "cidade", "uf", "cep", "email", "telefone",
  "representante_nome", "foro_padrao", "logo_url",
] as const;

const QUANTITY_FIELDS: Array<[string, string, string]> = [
  ["qtd_videos", "Vídeos", "unidade"],
  ["qtd_artes_ia", "Artes com apoio de IA", "unidade"],
  ["qtd_cards", "Cards/carrosséis", "unidade"],
  ["qtd_stories", "Stories", "unidade"],
  ["qtd_pecas_extras", "Peças extras", "unidade"],
];

export type ContractDocumentDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
  randomUUID?: () => string;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: ContractDocumentDependencies = {
  createClient: createClientFromRequest,
};

class ContractDocumentError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

function errorResponse(error: ContractDocumentError) {
  return Response.json({
    error: error.message,
    code: error.code,
    ...(error.details ? { details: error.details } : {}),
  }, { status: error.status });
}

function text(value: unknown) {
  return String(value || "").trim();
}

function positiveNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function optionalPositiveInteger(value: unknown) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function compactObject(record: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => (
    value !== undefined && value !== null && value !== ""
  )));
}

function splitRegisteredList(value: unknown) {
  return text(value)
    .split(/\r?\n|;/)
    .map((item) => item.replace(/^[-•]\s*/, "").trim())
    .filter(Boolean);
}

function sortCanonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortCanonical);
  if (!value || typeof value !== "object") return value;
  return Object.keys(value as Record<string, unknown>).sort().reduce((result, key) => {
    result[key] = sortCanonical((value as Record<string, unknown>)[key]);
    return result;
  }, {} as Record<string, unknown>);
}

export function canonicalContractJson(value: unknown) {
  return JSON.stringify(sortCanonical(value));
}

async function sha256(value: unknown) {
  const bytes = new TextEncoder().encode(canonicalContractJson(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function contractorSnapshot(config: any) {
  return compactObject(Object.fromEntries(COMPANY_FIELDS.map((field) => [field, text(config?.[field])])));
}

function clientSnapshot(client: any) {
  const legalName = client?.tipo_pessoa === "pj" ? text(client?.razao_social) : text(client?.nome);
  return compactObject({
    tipo_pessoa: text(client?.tipo_pessoa),
    nome_legal: legalName,
    nome_fantasia: text(client?.nome_fantasia),
    cpf_cnpj: client?.tipo_pessoa === "pj" ? text(client?.cnpj) : text(client?.cpf),
    endereco: text(client?.rua),
    numero: text(client?.numero),
    complemento: text(client?.complemento),
    bairro: text(client?.bairro),
    cidade: text(client?.cidade),
    uf: text(client?.estado),
    cep: text(client?.cep),
    email: text(client?.email),
    telefone: text(client?.telefone_whatsapp),
    representante_legal_nome: text(client?.representante_legal_nome),
  });
}

function scopeSnapshot(contract: any, catalog: any) {
  const deliverables: Array<{ description: string; quantity?: number; unit?: string }> =
    splitRegisteredList(catalog?.inclui).map((description) => ({ description }));
  for (const [field, label, unit] of QUANTITY_FIELDS) {
    const quantity = optionalPositiveInteger(catalog?.[field]);
    if (quantity) deliverables.push({ description: label, quantity, unit });
  }
  if (catalog?.tem_trafego === true) deliverables.push({ description: "Gestão de tráfego pago" });
  if (catalog?.tem_relatorio === true) deliverables.push({ description: "Relatório" });
  if (catalog?.tem_check_semanal === true) deliverables.push({ description: "Check semanal" });
  if (catalog?.inclui_consultoria === true) deliverables.push({ description: "Consultoria" });
  if (catalog?.inclui_story_sazonal === true) deliverables.push({ description: "Story sazonal" });

  return compactObject({
    catalogo_id: text(catalog?.id),
    servico_principal: text(catalog?.nome_produto),
    linha: text(catalog?.linha),
    tipo_contrato: text(catalog?.tipo_contrato),
    objeto: text(catalog?.descricao_operacional || catalog?.entrega_padrao),
    entrega_padrao: text(catalog?.entrega_padrao),
    deliverables,
    nao_inclui: splitRegisteredList(catalog?.nao_inclui),
    ajustes: text(catalog?.ajustes),
    aprovacao: text(catalog?.aprovacao),
    escopo_personalizado: text(contract?.escopo_personalizado),
  });
}

function financialSnapshot(contract: any) {
  return compactObject({
    tipo_valor: text(contract?.tipo_valor),
    valor: positiveNumber(contract?.valor_mensal),
    forma_pagamento: text(contract?.forma_pagamento),
    condicoes_pagamento: text(contract?.condicoes_pagamento),
    dia_vencimento: optionalPositiveInteger(contract?.dia_vencimento),
    numero_parcelas: optionalPositiveInteger(contract?.numero_parcelas),
    verba_anuncio: Number.isFinite(Number(contract?.verba_anuncio)) ? Number(contract.verba_anuncio) : 0,
  });
}

function termSnapshot(contract: any) {
  return compactObject({
    data_inicio: text(contract?.data_inicio),
    data_fim: text(contract?.data_fim),
    duracao_minima_meses: optionalPositiveInteger(contract?.duracao_minima_meses),
    regra_renovacao: text(contract?.regra_renovacao),
  });
}

function clausesOptionsSnapshot(contract: any, catalog: any, config: any) {
  return compactObject({
    sla_aprovacao: text(contract?.sla_aprovacao),
    revisoes: text(catalog?.ajustes),
    autorizacao_uso_portfolio: text(contract?.autorizacao_uso_portfolio),
    texto_personalizado_uso_portfolio: text(contract?.texto_personalizado_uso_portfolio),
    regra_propriedade_intelectual: text(contract?.regra_propriedade_intelectual),
    texto_personalizado_propriedade_intelectual: text(contract?.texto_personalizado_propriedade_intelectual),
    foro: text(config?.foro_padrao),
    inclui_trafego_pago: catalog?.tem_trafego === true,
    inclui_audiovisual: positiveNumber(catalog?.qtd_videos) > 0 || /audiovisual|grava[cç][aã]o|v[ií]deo/i.test(text(catalog?.linha)),
  });
}

function missingAddress(snapshot: any, prefix: string) {
  const checks: Array<[string, string]> = [
    ["endereco", `${prefix}: endereço ausente`],
    ["numero", `${prefix}: número do endereço ausente`],
    ["cidade", `${prefix}: cidade ausente`],
    ["uf", `${prefix}: UF ausente`],
    ["cep", `${prefix}: CEP ausente`],
  ];
  return checks.filter(([field]) => !text(snapshot?.[field])).map(([, label]) => label);
}

export function validateContractPartyData(input: {
  contract: any;
  client: any;
  catalog: any;
  company: any;
}) {
  const missing: string[] = [];
  const company = contractorSnapshot(input.company);
  const client = clientSnapshot(input.client);
  const scope = scopeSnapshot(input.contract, input.catalog);
  const financial = financialSnapshot(input.contract);
  const term = termSnapshot(input.contract);
  const options = clausesOptionsSnapshot(input.contract, input.catalog, input.company);

  if (!text(company.razao_social)) missing.push("Contratada: razão social ausente");
  if (!text(company.cpf_cnpj)) missing.push("Contratada: CPF/CNPJ ausente");
  missing.push(...missingAddress(company, "Contratada"));
  if (!text(company.foro_padrao)) missing.push("Contratada: foro padrão ausente");

  if (!input.client) missing.push("Contratante: cliente não encontrado");
  else {
    if (!text(client.tipo_pessoa) || !["pf", "pj"].includes(text(client.tipo_pessoa))) {
      missing.push("Contratante: tipo de pessoa não definido");
    }
    if (!text(client.nome_legal)) {
      missing.push(client.tipo_pessoa === "pj" ? "Contratante: razão social ausente" : "Contratante: nome completo ausente");
    }
    if (!text(client.cpf_cnpj)) {
      missing.push(client.tipo_pessoa === "pj" ? "Contratante: CNPJ ausente" : "Contratante: CPF ausente");
    }
    missing.push(...missingAddress(client, "Contratante"));
  }

  if (!text(input.contract?.codigo_contrato)) missing.push("Contrato: número/código ausente");
  if (!text(input.contract?.nome_contrato)) missing.push("Contrato: objeto/título ausente");
  if (!input.catalog) missing.push("Contrato: serviço do Catálogo não encontrado");
  const hasScope = Boolean(
    text(scope.objeto)
    || text(scope.entrega_padrao)
    || (Array.isArray(scope.deliverables) && scope.deliverables.length > 0)
    || text(scope.escopo_personalizado)
  );
  if (!hasScope) missing.push("Contrato: escopo/entregáveis não definidos");
  if (!positiveNumber(financial.valor)) missing.push("Contrato: valor não definido");
  if (!text(financial.tipo_valor)) missing.push("Contrato: natureza do valor não definida");
  if (!text(financial.forma_pagamento)) missing.push("Contrato: forma de pagamento não definida");
  if (!text(financial.condicoes_pagamento)) missing.push("Contrato: condições de pagamento não definidas");
  if (!text(term.data_inicio)) missing.push("Contrato: data de início ausente");
  if (!text(term.data_fim) && !positiveNumber(term.duracao_minima_meses)) missing.push("Contrato: vigência não definida");
  if (!text(term.regra_renovacao)) missing.push("Contrato: regra de renovação não definida");
  if (!text(options.autorizacao_uso_portfolio)) missing.push("Contrato: autorização de uso em portfólio não definida");
  if (options.autorizacao_uso_portfolio === "personalizado" && !text(options.texto_personalizado_uso_portfolio)) {
    missing.push("Contrato: texto personalizado de uso em portfólio ausente");
  }
  if (!text(options.regra_propriedade_intelectual)) missing.push("Contrato: regra de propriedade intelectual não definida");
  if (options.regra_propriedade_intelectual === "personalizado" && !text(options.texto_personalizado_propriedade_intelectual)) {
    missing.push("Contrato: texto personalizado de propriedade intelectual ausente");
  }
  return [...new Set(missing)];
}

export function buildContractDocumentSnapshot(input: {
  contract: any;
  client: any;
  catalog: any;
  company: any;
  generatedAt: string;
  generatedBy: string;
  generatedByName: string;
  documentVersion: string;
  status: "rascunho" | "emitido";
}) {
  return {
    contrato_id: text(input.contract?.id),
    cliente_id: text(input.client?.id),
    numero_contrato: text(input.contract?.codigo_contrato),
    nome_contrato: text(input.contract?.nome_contrato),
    document_version: input.documentVersion,
    template_version: CONTRACT_TEMPLATE_VERSION,
    generated_at: input.generatedAt,
    generated_by: input.generatedBy,
    generated_by_name: input.generatedByName,
    contratada_snapshot: contractorSnapshot(input.company),
    contratante_snapshot: clientSnapshot(input.client),
    scope_snapshot: scopeSnapshot(input.contract, input.catalog),
    financial_snapshot: financialSnapshot(input.contract),
    term_snapshot: termSnapshot(input.contract),
    clauses_options_snapshot: clausesOptionsSnapshot(input.contract, input.catalog, input.company),
    status_documento: input.status,
  };
}

function requireAdmin(profile: any, module: "contratos" | "configuracoes") {
  if (normalizeRole(profile?.papel) !== "admin" || !canAccessModule(profile, module)) {
    throw new ContractDocumentError(403, "Acesso negado.", "FORBIDDEN");
  }
}

function actorId(user: any) {
  return text(user?.id) || "usuario-autenticado";
}

async function findCompanyConfig(entities: any) {
  const rows = await entities.AppConfig.filter({ config_key: COMPANY_CONFIG_KEY }, "-updated_date", 10);
  const active = Array.isArray(rows) ? rows : [];
  if (active.length > 1) {
    throw new ContractDocumentError(409, "Há configurações jurídicas duplicadas.", "DUPLICATE_COMPANY_SETTINGS");
  }
  return active[0] || null;
}

async function loadContractGraph(entities: any, contractId: string) {
  const contract = await entities.Contrato.get(contractId).catch(() => null);
  if (!contract || contract.arquivado === true) {
    throw new ContractDocumentError(404, "Contrato não encontrado.", "CONTRACT_NOT_FOUND");
  }
  const client = await entities.Cliente.get(text(contract.cliente_id)).catch(() => null);
  if (!client || client.arquivado === true) {
    throw new ContractDocumentError(422, "Não é possível gerar o contrato ainda.", "CONTRACT_DATA_INCOMPLETE", {
      missingFields: ["Contratante: cliente não encontrado"],
    });
  }
  const catalog = await entities.Catalogo.get(text(contract.produto_catalogo_id)).catch(() => null);
  const company = await findCompanyConfig(entities);
  return { contract, client, catalog, company };
}

function versionId(now: Date, randomUUID: () => string) {
  const stamp = now.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  return `${stamp}-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

async function appendContractEvent(entities: any, input: {
  action: string;
  contractId: string;
  clientId?: string;
  documentId?: string;
  templateVersion?: string;
  actor: string;
  timestamp: string;
  result: "success" | "blocked";
  errorCode?: string;
}) {
  const metadata = compactObject({
    contract_id: input.contractId,
    client_id: input.clientId,
    document_version_id: input.documentId,
    template_version: input.templateVersion,
    actor: input.actor,
    timestamp: input.timestamp,
    result: input.result,
    error_code: input.errorCode,
  });
  return entities.EventoSistema.create({
    entidade: "ContratoDocumento",
    registro_id: input.documentId || input.contractId,
    acao: input.action,
    dados_anteriores: "{}",
    dados_posteriores: canonicalContractJson(metadata),
    usuario_id: input.actor,
    origem: "funcao_backend",
    comando: input.action,
    correlation_id: crypto.randomUUID(),
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: input.timestamp,
  });
}

async function validatedSnapshot(entities: any, input: {
  contractId: string;
  user: any;
  profile: any;
  now: Date;
  documentVersion: string;
  status: "rascunho" | "emitido";
}) {
  const graph = await loadContractGraph(entities, input.contractId);
  const missingFields = validateContractPartyData(graph);
  if (missingFields.length > 0) {
    await appendContractEvent(entities, {
      action: "contract_generation_blocked",
      contractId: input.contractId,
      clientId: text(graph.client?.id),
      templateVersion: CONTRACT_TEMPLATE_VERSION,
      actor: actorId(input.user),
      timestamp: input.now.toISOString(),
      result: "blocked",
      errorCode: "CONTRACT_DATA_INCOMPLETE",
    }).catch(() => undefined);
    throw new ContractDocumentError(422, "Não é possível gerar o contrato ainda.", "CONTRACT_DATA_INCOMPLETE", { missingFields });
  }
  const snapshot = buildContractDocumentSnapshot({
    ...graph,
    generatedAt: input.now.toISOString(),
    generatedBy: actorId(input.user),
    generatedByName: text(input.profile?.nome || input.user?.full_name),
    documentVersion: input.documentVersion,
    status: input.status,
  });
  return { graph, snapshot: { ...snapshot, document_hash: await sha256(snapshot) } };
}

async function getLinkedDocument(entities: any, contractId: string, documentId: string) {
  const contract = await entities.Contrato.get(contractId).catch(() => null);
  if (!contract || contract.arquivado === true) {
    throw new ContractDocumentError(404, "Contrato não encontrado.", "CONTRACT_NOT_FOUND");
  }
  const document = await entities.ContratoDocumento.get(documentId).catch(() => null);
  if (!document) throw new ContractDocumentError(404, "Versão do contrato não encontrada.", "DOCUMENT_NOT_FOUND");
  if (text(document.contrato_id) !== contractId || text(document.cliente_id) !== text(contract.cliente_id)) {
    throw new ContractDocumentError(403, "Acesso negado.", "INVALID_DOCUMENT_RELATIONSHIP");
  }
  return document;
}

function documentMetadata(document: any) {
  return {
    id: text(document?.id),
    contrato_id: text(document?.contrato_id),
    cliente_id: text(document?.cliente_id),
    numero_contrato: text(document?.numero_contrato),
    document_version: text(document?.document_version),
    template_version: text(document?.template_version),
    generated_at: text(document?.generated_at),
    generated_by: text(document?.generated_by),
    generated_by_name: text(document?.generated_by_name),
    document_hash: text(document?.document_hash),
    status_documento: text(document?.status_documento),
  };
}

function normalizeCompanyPatch(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ContractDocumentError(400, "Dados jurídicos inválidos.", "INVALID_COMPANY_SETTINGS");
  }
  const input = payload as Record<string, unknown>;
  const forbidden = Object.keys(input).find((field) => !(COMPANY_FIELDS as readonly string[]).includes(field));
  if (forbidden) throw new ContractDocumentError(400, `Campo não permitido: ${forbidden}.`, "FIELD_NOT_ALLOWED");
  return Object.fromEntries(COMPANY_FIELDS.map((field) => [field, text(input[field]).slice(0, 500)]));
}

export async function handleRequest(req: Request, deps: ContractDocumentDependencies = defaultDependencies) {
  const base44 = deps.createClient(req);
  const now = deps.now || (() => new Date());
  const randomUUID = deps.randomUUID || (() => crypto.randomUUID());
  try {
    const user = await base44.auth.me();
    if (!user) throw new ContractDocumentError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await req.json().catch(() => null);
    const operation = text(body?.operation);
    if (!OPERATIONS.has(operation)) throw new ContractDocumentError(400, "Operação não permitida.", "OPERATION_NOT_ALLOWED");
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { now, allowBootstrap: true, touchLastAccess: false });
    if (!access.allowed || !access.rawProfile) throw new ContractDocumentError(403, "Acesso negado.", "FORBIDDEN");
    const profile = access.rawProfile;

    if (operation === "get_company_settings") {
      requireAdmin(profile, "configuracoes");
      const settings = await findCompanyConfig(entities);
      return Response.json({ settings: settings ? { id: settings.id, ...contractorSnapshot(settings) } : {} });
    }

    if (operation === "update_company_settings") {
      requireAdmin(profile, "configuracoes");
      const patch = normalizeCompanyPatch(body?.data);
      const current = await findCompanyConfig(entities);
      const settings = current
        ? await entities.AppConfig.update(current.id, patch)
        : await entities.AppConfig.create({ config_key: COMPANY_CONFIG_KEY, ...patch });
      const timestamp = now().toISOString();
      const auditRecorded = await entities.EventoSistema.create({
        entidade: "AppConfig", registro_id: text(settings.id), acao: "contract_company_settings_updated",
        dados_anteriores: "{}",
        dados_posteriores: canonicalContractJson({ changed_fields: Object.keys(patch).sort(), actor: actorId(user), timestamp }),
        usuario_id: actorId(user), origem: "funcao_backend", comando: "contract_company_settings_updated",
        correlation_id: crypto.randomUUID(), status_processamento: "nao_aplicavel",
        processado_pelo_agente: false, erro_processamento: "", data_evento: timestamp,
      }).then(() => true).catch(() => false);
      return Response.json({
        settings: { id: settings.id, ...contractorSnapshot(settings) },
        auditRecorded,
        warnings: auditRecorded ? [] : ["Os dados foram salvos, mas o evento de auditoria não foi registrado."],
      });
    }

    requireAdmin(profile, "contratos");
    const contractId = text(body?.contractId);
    if (!contractId) throw new ContractDocumentError(400, "Contrato não informado.", "CONTRACT_ID_REQUIRED");

    if (operation === "preview") {
      const timestamp = now();
      const { snapshot } = await validatedSnapshot(entities, {
        contractId, user, profile, now: timestamp, documentVersion: "preview-current", status: "rascunho",
      });
      const auditRecorded = await appendContractEvent(entities, {
        action: "contract_preview_generated", contractId, clientId: text(snapshot.cliente_id),
        templateVersion: CONTRACT_TEMPLATE_VERSION, actor: actorId(user), timestamp: timestamp.toISOString(), result: "success",
      }).then(() => true).catch(() => false);
      return Response.json({
        snapshot,
        auditRecorded,
        warnings: auditRecorded ? [] : ["A prévia foi gerada, mas o evento de auditoria não foi registrado."],
      });
    }

    if (operation === "issue") {
      const timestamp = now();
      const currentDocuments = await entities.ContratoDocumento.filter({ contrato_id: contractId }, "-generated_at", 100);
      const { snapshot } = await validatedSnapshot(entities, {
        contractId, user, profile, now: timestamp,
        documentVersion: versionId(timestamp, randomUUID), status: "emitido",
      });
      const created = await entities.ContratoDocumento.create(snapshot);
      const replacementFailures: string[] = [];
      for (const previous of Array.isArray(currentDocuments) ? currentDocuments : []) {
        if (previous.status_documento === "emitido") {
          await entities.ContratoDocumento.update(previous.id, { status_documento: "substituido" }).catch(() => {
            replacementFailures.push(text(previous.id));
          });
        }
      }
      const versionAuditRecorded = await appendContractEvent(entities, {
        action: "contract_version_created", contractId, clientId: text(snapshot.cliente_id), documentId: text(created.id),
        templateVersion: CONTRACT_TEMPLATE_VERSION, actor: actorId(user), timestamp: timestamp.toISOString(), result: "success",
      }).then(() => true).catch(() => false);
      const issueAuditRecorded = await appendContractEvent(entities, {
        action: "contract_issued", contractId, clientId: text(snapshot.cliente_id), documentId: text(created.id),
        templateVersion: CONTRACT_TEMPLATE_VERSION, actor: actorId(user), timestamp: timestamp.toISOString(), result: "success",
      }).then(() => true).catch(() => false);
      const warnings = [
        ...(!versionAuditRecorded || !issueAuditRecorded ? ["O contrato foi emitido, mas um ou mais eventos de auditoria não foram registrados."] : []),
        ...(replacementFailures.length ? ["A nova versão foi emitida, mas uma versão anterior não pôde ser marcada como substituída."] : []),
      ];
      return Response.json({
        document: created,
        auditRecorded: versionAuditRecorded && issueAuditRecorded,
        replacementCompleted: replacementFailures.length === 0,
        warnings,
      });
    }

    if (operation === "list_versions") {
      const contract = await entities.Contrato.get(contractId).catch(() => null);
      if (!contract || contract.arquivado === true) throw new ContractDocumentError(404, "Contrato não encontrado.", "CONTRACT_NOT_FOUND");
      const rows = await entities.ContratoDocumento.filter({ contrato_id: contractId }, "-generated_at", 100);
      const documents = (Array.isArray(rows) ? rows : [])
        .filter((document: any) => text(document.cliente_id) === text(contract.cliente_id))
        .map(documentMetadata);
      return Response.json({ documents });
    }

    const documentId = text(body?.documentId);
    if (!documentId) throw new ContractDocumentError(400, "Versão não informada.", "DOCUMENT_ID_REQUIRED");
    const document = await getLinkedDocument(entities, contractId, documentId);
    let auditRecorded = true;
    if (operation === "record_download") {
      auditRecorded = await appendContractEvent(entities, {
        action: "contract_pdf_downloaded", contractId, clientId: text(document.cliente_id), documentId,
        templateVersion: text(document.template_version), actor: actorId(user), timestamp: now().toISOString(), result: "success",
      }).then(() => true).catch(() => false);
    }
    return Response.json({
      document,
      auditRecorded,
      warnings: auditRecorded ? [] : ["O PDF foi disponibilizado, mas o evento de auditoria não foi registrado."],
    });
  } catch (caught) {
    const error = caught instanceof ContractDocumentError
      ? caught
      : new ContractDocumentError(500, "Não foi possível concluir a operação do contrato.", "CONTRACT_DOCUMENT_FAILED");
    deps.log?.({ function: "manageContractDocument", status: error.status, code: error.code });
    return errorResponse(error);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
