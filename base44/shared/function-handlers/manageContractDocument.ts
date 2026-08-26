import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import {
  canAccessModule,
  canPerform,
  normalizeRole,
  resolveAccessProfile,
} from "../nextos-access.ts";
import {
  ACTIVE_CONTRACT_TEMPLATE_VERSION,
  CONTRACT_TEMPLATE_REGISTRY,
  isSupportedContractTemplateVersion,
} from "../contract-template-registry.ts";

export const CONTRACT_TEMPLATE_VERSION = ACTIVE_CONTRACT_TEMPLATE_VERSION;
export const COMPANY_CONFIG_KEY = "next_legal_contracting_party";

const OPERATIONS = new Set([
  "get_company_settings",
  "update_company_settings",
  "preview",
  "issue",
  "preview_consolidated",
  "issue_consolidated",
  "list_versions",
  "get_version",
  "record_download",
]);

const issuanceLocks = new Map<string, Promise<void>>();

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

const INTEGRITY_FIELDS = [
  "contrato_id", "cliente_id", "numero_contrato", "nome_contrato",
  "document_version", "template_version", "generated_at", "generated_by",
  "generated_by_name", "contratada_snapshot", "contratante_snapshot",
  "scope_snapshot", "financial_snapshot", "term_snapshot", "clauses_options_snapshot",
  "tipo_documento", "contratos_ids", "consolidacao_chave", "contratos_snapshot",
] as const;

export function contractDocumentIntegrityPayload(document: any) {
  return Object.fromEntries(INTEGRITY_FIELDS.map((field) => [field, document?.[field]]));
}

export function calculateContractDocumentHash(document: any) {
  return sha256(contractDocumentIntegrityPayload(document));
}

export async function verifyContractDocumentIntegrity(document: any) {
  if (!isSupportedContractTemplateVersion(document?.template_version)) return false;
  const storedHash = text(document?.document_hash);
  return Boolean(storedHash) && storedHash === await calculateContractDocumentHash(document);
}

function contractorSnapshot(config: any) {
  const logoUrl = text(config?.logo_url);
  return compactObject({
    ...Object.fromEntries(COMPANY_FIELDS.map((field) => [field, text(config?.[field])])),
    logo_asset_snapshot: logoUrl
      ? { strategy: "company_logo_url_v1", url: logoUrl, label: text(config?.nome_fantasia || config?.razao_social) }
      : { strategy: "company_name_v1", label: text(config?.nome_fantasia || config?.razao_social) },
  });
}

function companySettingsResponse(config: any) {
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

const BRAZILIAN_UFS = new Set([
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG",
  "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

function digits(value: unknown) {
  return text(value).replace(/\D/g, "");
}

function hasValidCpf(value: unknown) {
  const number = digits(value);
  if (!/^\d{11}$/.test(number) || /^(\d)\1+$/.test(number)) return false;
  const check = (length: number) => {
    const sum = number.slice(0, length).split("").reduce((total, digit, index) => (
      total + Number(digit) * (length + 1 - index)
    ), 0);
    const remainder = (sum * 10) % 11;
    return (remainder === 10 ? 0 : remainder) === Number(number[length]);
  };
  return check(9) && check(10);
}

function hasValidCnpj(value: unknown) {
  const number = digits(value);
  if (!/^\d{14}$/.test(number) || /^(\d)\1+$/.test(number)) return false;
  const check = (length: number) => {
    const factors = length === 12
      ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = number.slice(0, length).split("").reduce((total, digit, index) => (
      total + Number(digit) * factors[index]
    ), 0);
    const remainder = sum % 11;
    return (remainder < 2 ? 0 : 11 - remainder) === Number(number[length]);
  };
  return check(12) && check(13);
}

function hasValidCpfOrCnpj(value: unknown) {
  const length = digits(value).length;
  return length === 11 ? hasValidCpf(value) : length === 14 && hasValidCnpj(value);
}

function hasValidCep(value: unknown) {
  return /^\d{8}$/.test(digits(value));
}

function hasValidIsoDate(value: unknown) {
  const raw = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [year, month, day] = raw.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day;
}

function hasValue(value: unknown) {
  return value !== undefined && value !== null && text(value) !== "";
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
  else if (!hasValidCpfOrCnpj(company.cpf_cnpj)) missing.push("Contratada: CPF/CNPJ inválido");
  missing.push(...missingAddress(company, "Contratada"));
  if (text(company.cep) && !hasValidCep(company.cep)) missing.push("Contratada: CEP inválido");
  if (text(company.uf) && !BRAZILIAN_UFS.has(text(company.uf).toUpperCase())) missing.push("Contratada: UF inválida");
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
    } else if (client.tipo_pessoa === "pj" ? !hasValidCnpj(client.cpf_cnpj) : !hasValidCpf(client.cpf_cnpj)) {
      missing.push(client.tipo_pessoa === "pj" ? "Contratante: CNPJ inválido" : "Contratante: CPF inválido");
    }
    missing.push(...missingAddress(client, "Contratante"));
    if (text(client.cep) && !hasValidCep(client.cep)) missing.push("Contratante: CEP inválido");
    if (text(client.uf) && !BRAZILIAN_UFS.has(text(client.uf).toUpperCase())) missing.push("Contratante: UF inválida");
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
  else if (!["mensal", "total"].includes(text(financial.tipo_valor))) missing.push("Contrato: natureza do valor inválida");
  if (!text(financial.forma_pagamento)) missing.push("Contrato: forma de pagamento não definida");
  if (!text(financial.condicoes_pagamento)) missing.push("Contrato: condições de pagamento não definidas");
  if (!text(term.data_inicio)) missing.push("Contrato: data de início ausente");
  else if (!hasValidIsoDate(term.data_inicio)) missing.push("Contrato: data de início inválida");
  if (text(term.data_fim) && !hasValidIsoDate(term.data_fim)) missing.push("Contrato: data de fim inválida");
  if (hasValidIsoDate(term.data_inicio) && hasValidIsoDate(term.data_fim) && text(term.data_fim) < text(term.data_inicio)) {
    missing.push("Contrato: data de fim anterior à data de início");
  }
  if (!text(term.data_fim) && !positiveNumber(term.duracao_minima_meses)) missing.push("Contrato: vigência não definida");
  if (hasValue(input.contract?.duracao_minima_meses)) {
    const duration = Number(input.contract.duracao_minima_meses);
    if (!Number.isInteger(duration) || duration < 0) missing.push("Contrato: duração mínima inválida");
    else if (!text(term.data_fim) && duration === 0) missing.push("Contrato: duração mínima deve ser maior que zero sem data final");
  }
  if (hasValue(input.contract?.dia_vencimento)) {
    const dueDay = Number(input.contract.dia_vencimento);
    if (dueDay !== 0 && (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)) missing.push("Contrato: dia de vencimento inválido");
  }
  if (hasValue(input.contract?.numero_parcelas)) {
    const installments = Number(input.contract.numero_parcelas);
    if (installments !== 0 && (!Number.isInteger(installments) || installments < 1)) missing.push("Contrato: número de parcelas inválido");
  }
  if (/parcel/i.test(text(input.contract?.condicoes_pagamento)) && !optionalPositiveInteger(input.contract?.numero_parcelas)) {
    missing.push("Contrato: número de parcelas obrigatório para a condição informada");
  }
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

function requireDocumentRead(profile: any) {
  if (!canPerform(profile, "read", "ContratoDocumento")) {
    throw new ContractDocumentError(403, "Acesso negado.", "FORBIDDEN");
  }
}

function actorId(user: any) {
  return text(user?.id) || "usuario-autenticado";
}

async function findCompanyConfig(entities: any, empresaId: string) {
  const rows = await entities.AppConfig.filter({ config_key: COMPANY_CONFIG_KEY, empresa_id: empresaId }, "-updated_date", 10);
  const active = Array.isArray(rows) ? rows : [];
  if (active.length > 1) {
    throw new ContractDocumentError(409, "Há configurações jurídicas duplicadas.", "DUPLICATE_COMPANY_SETTINGS");
  }
  return active[0] || null;
}

async function loadContractGraph(entities: any, contractId: string, empresaId: string) {
  const contract = await entities.Contrato.get(contractId).catch(() => null);
  if (!contract || String(contract.empresa_id || "") !== empresaId) {
    throw new ContractDocumentError(404, "Contrato não encontrado.", "CONTRACT_NOT_FOUND");
  }
  if (contract.arquivado === true || contract.status_contrato === "encerrado") {
    throw new ContractDocumentError(409, "Este contrato está encerrado. Consulte as versões já emitidas; novas emissões não são permitidas.", "CONTRACT_CLOSED");
  }
  const client = await entities.Cliente.get(text(contract.cliente_id)).catch(() => null);
  if (!client || String(client.empresa_id || "") !== empresaId || client.arquivado === true) {
    throw new ContractDocumentError(422, "Não é possível gerar o contrato ainda.", "CONTRACT_DATA_INCOMPLETE", {
      missingFields: ["Contratante: cliente não encontrado"],
    });
  }
  const catalog = await entities.Catalogo.get(text(contract.produto_catalogo_id)).catch(() => null);
  if (catalog && String(catalog.empresa_id || "") !== empresaId) throw new ContractDocumentError(404, "Serviço do catálogo não encontrado.", "CATALOG_NOT_FOUND");
  const company = await findCompanyConfig(entities, empresaId);
  return { contract, client, catalog, company };
}

function normalizedContractIds(value: unknown) {
  const ids = Array.isArray(value) ? value.map((item) => text(item)).filter(Boolean) : [];
  return [...new Set(ids)].sort();
}

async function loadConsolidatedGraphs(entities: any, contractIdsValue: unknown, empresaId: string) {
  const contractIds = normalizedContractIds(contractIdsValue);
  if (contractIds.length < 2) {
    throw new ContractDocumentError(400, "Selecione pelo menos dois contratos para consolidar.", "CONSOLIDATED_MIN_CONTRACTS");
  }
  if (contractIds.length > 12) {
    throw new ContractDocumentError(400, "Selecione no máximo 12 contratos por documento consolidado.", "CONSOLIDATED_MAX_CONTRACTS");
  }
  const graphs = await Promise.all(contractIds.map((contractId) => loadContractGraph(entities, contractId, empresaId)));
  const clientIds = new Set(graphs.map((graph) => text(graph.contract?.cliente_id)));
  if (clientIds.size !== 1) {
    throw new ContractDocumentError(422, "Os contratos selecionados precisam pertencer ao mesmo cliente.", "CONSOLIDATED_CLIENT_MISMATCH");
  }
  const firstOptions = clausesOptionsSnapshot(graphs[0].contract, graphs[0].catalog, graphs[0].company);
  for (const graph of graphs.slice(1)) {
    const options = clausesOptionsSnapshot(graph.contract, graph.catalog, graph.company);
    const samePortfolio = text(options.autorizacao_uso_portfolio) === text(firstOptions.autorizacao_uso_portfolio)
      && text(options.texto_personalizado_uso_portfolio) === text(firstOptions.texto_personalizado_uso_portfolio);
    const sameIp = text(options.regra_propriedade_intelectual) === text(firstOptions.regra_propriedade_intelectual)
      && text(options.texto_personalizado_propriedade_intelectual) === text(firstOptions.texto_personalizado_propriedade_intelectual);
    if (!samePortfolio || !sameIp) {
      throw new ContractDocumentError(422, "Os contratos selecionados possuem regras jurídicas diferentes de portfólio ou propriedade intelectual. Alinhe essas regras antes de consolidar.", "CONSOLIDATED_LEGAL_TERMS_MISMATCH");
    }
  }
  return { contractIds, graphs };
}

async function buildConsolidatedSnapshot(entities: any, input: {
  contractIds: unknown;
  user: any;
  profile: any;
  generatedAt: string;
  documentVersion: string;
  status: "rascunho" | "emitido";
}) {
  const empresaId = String(input.profile?.empresa_id || "");
  const { contractIds, graphs } = await loadConsolidatedGraphs(entities, input.contractIds, empresaId);
  const missingFields: string[] = [];
  graphs.forEach((graph, index) => {
    validateContractPartyData(graph).forEach((field) => missingFields.push(`Serviço ${index + 1}: ${field}`));
  });
  if (missingFields.length > 0) {
    throw new ContractDocumentError(422, "Não é possível gerar o contrato consolidado ainda.", "CONTRACT_DATA_INCOMPLETE", {
      missingFields: [...new Set(missingFields)],
    });
  }
  const first = graphs[0];
  const contractsSnapshot = graphs.map((graph) => ({
    contrato_id: text(graph.contract?.id),
    numero_contrato: text(graph.contract?.codigo_contrato),
    nome_contrato: text(graph.contract?.nome_contrato),
    scope_snapshot: scopeSnapshot(graph.contract, graph.catalog),
    financial_snapshot: financialSnapshot(graph.contract),
    term_snapshot: termSnapshot(graph.contract),
    clauses_options_snapshot: clausesOptionsSnapshot(graph.contract, graph.catalog, graph.company),
  }));
  const consolidationKey = contractIds.join("|");
  const snapshot: any = {
    empresa_id: empresaId,
    contrato_id: contractIds[0],
    cliente_id: text(first.client?.id),
    numero_contrato: `${text(first.contract?.codigo_contrato) || "CONTRATO"}+${contractIds.length - 1}`,
    nome_contrato: `Contrato consolidado — ${text(first.client?.nome_fantasia || first.client?.nome || first.client?.razao_social)}`,
    tipo_documento: "consolidado",
    contratos_ids: contractIds,
    consolidacao_chave: consolidationKey,
    contratos_snapshot: contractsSnapshot,
    document_version: input.documentVersion,
    template_version: CONTRACT_TEMPLATE_VERSION,
    generated_at: input.generatedAt,
    generated_by: actorId(input.user),
    generated_by_name: text(input.profile?.nome || input.user?.full_name),
    contratada_snapshot: contractorSnapshot(first.company),
    contratante_snapshot: clientSnapshot(first.client),
    scope_snapshot: { servico_principal: "Contratação consolidada", deliverables: [] },
    financial_snapshot: { valor: contractsSnapshot.reduce((sum, item) => sum + positiveNumber(item.financial_snapshot?.valor), 0) },
    term_snapshot: {},
    clauses_options_snapshot: clausesOptionsSnapshot(first.contract, first.catalog, first.company),
    status_documento: input.status,
  };
  return { snapshot: { ...snapshot, document_hash: await calculateContractDocumentHash(snapshot) }, graphs, consolidationKey };
}

function issueDocumentVersion(value: unknown) {
  const key = text(value);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(key)) {
    throw new ContractDocumentError(400, "Identificador da tentativa de emissão inválido.", "INVALID_IDEMPOTENCY_KEY");
  }
  return `issue-${key}`;
}

async function withIssuanceLock<T>(contractId: string, operation: () => Promise<T>) {
  const previous = issuanceLocks.get(contractId) || Promise.resolve();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const marker = previous.catch(() => undefined).then(() => gate);
  issuanceLocks.set(contractId, marker);
  await previous.catch(() => undefined);
  try {
    return await operation();
  } finally {
    release();
    if (issuanceLocks.get(contractId) === marker) issuanceLocks.delete(contractId);
  }
}

async function appendContractEvent(entities: any, input: {
  empresaId: string;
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
    empresa_id: input.empresaId,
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

async function ensureContractEvent(entities: any, input: Parameters<typeof appendContractEvent>[1]) {
  if (input.documentId) {
    const current = await entities.EventoSistema.filter({
      empresa_id: input.empresaId,
      registro_id: input.documentId,
      acao: input.action,
    }, "-data_evento", 1);
    if (Array.isArray(current) && current.length > 0) return current[0];
  }
  return appendContractEvent(entities, input);
}

async function validatedSnapshot(entities: any, input: {
  contractId: string;
  user: any;
  profile: any;
  now: Date;
  documentVersion: string;
  status: "rascunho" | "emitido";
}) {
  const empresaId = String(input.profile?.empresa_id || "");
  const graph = await loadContractGraph(entities, input.contractId, empresaId);
  const missingFields = validateContractPartyData(graph);
  if (missingFields.length > 0) {
    await appendContractEvent(entities, {
      empresaId,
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
  return { graph, snapshot: { empresa_id: empresaId, ...snapshot, document_hash: await calculateContractDocumentHash(snapshot) } };
}

async function getLinkedDocument(entities: any, contractId: string, documentId: string, empresaId: string) {
  const contract = await entities.Contrato.get(contractId).catch(() => null);
  if (!contract || String(contract.empresa_id || "") !== empresaId) {
    throw new ContractDocumentError(404, "Contrato não encontrado.", "CONTRACT_NOT_FOUND");
  }
  const document = await entities.ContratoDocumento.get(documentId).catch(() => null);
  if (!document || String(document.empresa_id || "") !== empresaId) throw new ContractDocumentError(404, "Versão do contrato não encontrada.", "DOCUMENT_NOT_FOUND");
  if (text(document.contrato_id) !== contractId) {
    throw new ContractDocumentError(403, "Acesso negado.", "INVALID_DOCUMENT_RELATIONSHIP");
  }
  return document;
}

async function documentMetadata(document: any) {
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
    tipo_documento: text(document?.tipo_documento) || "individual",
    contratos_ids: Array.isArray(document?.contratos_ids) ? document.contratos_ids.map((item: unknown) => text(item)).filter(Boolean) : [],
    integrity_status: await verifyContractDocumentIntegrity(document) ? "valid" : "divergent",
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
  try {
    const user = await base44.auth.me();
    if (!user) throw new ContractDocumentError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHENTICATED");
    const body = await req.json().catch(() => null);
    const operation = text(body?.operation);
    if (!OPERATIONS.has(operation)) throw new ContractDocumentError(400, "Operação não permitida.", "OPERATION_NOT_ALLOWED");
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, { now, allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    if (!access.allowed || !access.rawProfile) throw new ContractDocumentError(403, "Acesso negado.", "FORBIDDEN");
    const profile = access.rawProfile;
    const empresaId = String(profile.empresa_id || "");

    if (operation === "get_company_settings") {
      requireAdmin(profile, "configuracoes");
      const settings = await findCompanyConfig(entities, empresaId);
      return Response.json({ settings: settings ? { id: settings.id, ...companySettingsResponse(settings) } : {} });
    }

    if (operation === "update_company_settings") {
      requireAdmin(profile, "configuracoes");
      const patch = normalizeCompanyPatch(body?.data);
      const current = await findCompanyConfig(entities, empresaId);
      const settings = current
        ? await entities.AppConfig.update(current.id, patch)
        : await entities.AppConfig.create({ empresa_id: empresaId, config_key: COMPANY_CONFIG_KEY, ...patch });
      const timestamp = now().toISOString();
      const auditRecorded = await entities.EventoSistema.create({
        empresa_id: empresaId,
        entidade: "AppConfig", registro_id: text(settings.id), acao: "contract_company_settings_updated",
        dados_anteriores: "{}",
        dados_posteriores: canonicalContractJson({ changed_fields: Object.keys(patch).sort(), actor: actorId(user), timestamp }),
        usuario_id: actorId(user), origem: "funcao_backend", comando: "contract_company_settings_updated",
        correlation_id: crypto.randomUUID(), status_processamento: "nao_aplicavel",
        processado_pelo_agente: false, erro_processamento: "", data_evento: timestamp,
      }).then(() => true).catch(() => false);
      return Response.json({
        settings: { id: settings.id, ...companySettingsResponse(settings) },
        auditRecorded,
        warnings: auditRecorded ? [] : ["Os dados foram salvos, mas o evento de auditoria não foi registrado."],
      });
    }

    if (["preview_consolidated", "issue_consolidated"].includes(operation)) {
      requireAdmin(profile, "contratos");
      const contractIds = normalizedContractIds(body?.contractIds);
      if (operation === "preview_consolidated") {
        const timestamp = now();
        const { snapshot } = await buildConsolidatedSnapshot(entities, {
          contractIds,
          user,
          profile,
          generatedAt: timestamp.toISOString(),
          documentVersion: "preview-consolidated-current",
          status: "rascunho",
        });
        return Response.json({ snapshot, warnings: [] });
      }

      const documentVersion = issueDocumentVersion(body?.idempotencyKey);
      const { snapshot: previewSnapshot, consolidationKey } = await buildConsolidatedSnapshot(entities, {
        contractIds,
        user,
        profile,
        generatedAt: now().toISOString(),
        documentVersion,
        status: "rascunho",
      });
      return await withIssuanceLock(`consolidated:${consolidationKey}`, async () => {
        const timestamp = now();
        const currentDocuments = await entities.ContratoDocumento.filter({
          empresa_id: empresaId,
          consolidacao_chave: consolidationKey,
          status_documento: "emitido",
        }, "-generated_at", 100);
        const attemptDocuments = await entities.ContratoDocumento.filter({
          empresa_id: empresaId,
          consolidacao_chave: consolidationKey,
          document_version: documentVersion,
        }, "generated_at", 10);
        if (Array.isArray(attemptDocuments) && attemptDocuments.length > 1) {
          throw new ContractDocumentError(409, "Há mais de uma versão para a mesma tentativa de emissão consolidada.", "DUPLICATE_DOCUMENT_VERSION");
        }
        let document = Array.isArray(attemptDocuments) ? attemptDocuments[0] : null;
        if (!document) {
          const rebuilt = await buildConsolidatedSnapshot(entities, {
            contractIds,
            user,
            profile,
            generatedAt: timestamp.toISOString(),
            documentVersion,
            status: "rascunho",
          });
          document = await entities.ContratoDocumento.create(rebuilt.snapshot);
        }
        if (document.status_documento !== "emitido") {
          document = await entities.ContratoDocumento.update(document.id, { status_documento: "emitido" });
        }
        for (const previous of Array.isArray(currentDocuments) ? currentDocuments : []) {
          if (text(previous.id) !== text(document.id) && previous.status_documento === "emitido") {
            await entities.ContratoDocumento.update(previous.id, { status_documento: "substituido" }).catch(() => undefined);
          }
        }
        await appendContractEvent(entities, {
          empresaId,
          action: "consolidated_contract_issued",
          contractId: text(previewSnapshot.contrato_id),
          clientId: text(previewSnapshot.cliente_id),
          documentId: text(document.id),
          templateVersion: text(document.template_version),
          actor: actorId(user),
          timestamp: text(document.generated_at) || timestamp.toISOString(),
          result: "success",
        }).catch(() => undefined);
        return Response.json({ document, emissionCompleted: true, retryRequired: false, warnings: [] });
      });
    }

    const contractId = text(body?.contractId);
    if (!contractId) throw new ContractDocumentError(400, "Contrato não informado.", "CONTRACT_ID_REQUIRED");

    if (["preview", "issue"].includes(operation)) requireAdmin(profile, "contratos");
    else requireDocumentRead(profile);

    if (operation === "preview") {
      const timestamp = now();
      const { snapshot } = await validatedSnapshot(entities, {
        contractId, user, profile, now: timestamp, documentVersion: "preview-current", status: "rascunho",
      });
      const auditRecorded = await appendContractEvent(entities, {
        empresaId,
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
      const documentVersion = issueDocumentVersion(body?.idempotencyKey);
      return await withIssuanceLock(contractId, async () => {
        const timestamp = now();
        const currentDocuments = await entities.ContratoDocumento.filter({
          empresa_id: empresaId,
          contrato_id: contractId,
          status_documento: "emitido",
        }, "-generated_at", 100);
        const attemptDocuments = await entities.ContratoDocumento.filter({
          empresa_id: empresaId,
          contrato_id: contractId,
          document_version: documentVersion,
        }, "generated_at", 10);
        if (Array.isArray(attemptDocuments) && attemptDocuments.length > 1) {
          throw new ContractDocumentError(
            409,
            "Há mais de uma versão para a mesma tentativa de emissão. A reconciliação manual é necessária.",
            "DUPLICATE_DOCUMENT_VERSION",
          );
        }
        let document = Array.isArray(attemptDocuments) ? attemptDocuments[0] : null;
        if (!document) {
          const { snapshot } = await validatedSnapshot(entities, {
            contractId, user, profile, now: timestamp,
            documentVersion, status: "rascunho",
          });
          document = await entities.ContratoDocumento.create(snapshot);
        }

        const auditInput = {
          empresaId,
          contractId,
          clientId: text(document.cliente_id),
          documentId: text(document.id),
          templateVersion: text(document.template_version),
          actor: actorId(user),
          timestamp: text(document.generated_at) || timestamp.toISOString(),
          result: "success" as const,
        };
        const versionAuditRecorded = await ensureContractEvent(entities, {
          ...auditInput, action: "contract_version_created",
        }).then(() => true).catch(() => false);
        const issueAuditRecorded = versionAuditRecorded && await ensureContractEvent(entities, {
          ...auditInput, action: "contract_issued",
        }).then(() => true).catch(() => false);

        if (!versionAuditRecorded || !issueAuditRecorded) {
          return Response.json({
            document,
            emissionCompleted: false,
            retryRequired: true,
            auditRecorded: false,
            replacementCompleted: false,
            warnings: ["A emissão ficou pendente porque a auditoria não foi concluída. Tente novamente; a mesma tentativa será retomada sem duplicar a versão."],
          }, { status: 202 });
        }

        if (document.status_documento !== "emitido") {
          const pendingDocument = document;
          document = await entities.ContratoDocumento.update(document.id, { status_documento: "emitido" })
            .catch(() => null);
          if (!document) {
            return Response.json({
              document: pendingDocument,
              emissionCompleted: false,
              retryRequired: true,
              auditRecorded: true,
              replacementCompleted: false,
              warnings: ["A auditoria foi registrada, mas a emissão ainda precisa ser finalizada. Tente novamente."],
            }, { status: 202 });
          }
        }

        const replacementFailures: string[] = [];
        for (const previous of Array.isArray(currentDocuments) ? currentDocuments : []) {
          if (text(previous.id) !== text(document.id) && previous.status_documento === "emitido") {
            await entities.ContratoDocumento.update(previous.id, { status_documento: "substituido" }).catch(() => {
              replacementFailures.push(text(previous.id));
            });
          }
        }
        return Response.json({
          document,
          emissionCompleted: true,
          retryRequired: false,
          auditRecorded: true,
          replacementCompleted: replacementFailures.length === 0,
          warnings: replacementFailures.length
            ? ["A nova versão foi emitida, mas uma versão anterior não pôde ser marcada como substituída."]
            : [],
        });
      });
    }

    if (operation === "list_versions") {
      const contract = await entities.Contrato.get(contractId).catch(() => null);
      if (!contract || String(contract.empresa_id || "") !== empresaId) throw new ContractDocumentError(404, "Contrato não encontrado.", "CONTRACT_NOT_FOUND");
      const rows = await entities.ContratoDocumento.filter({ contrato_id: contractId, empresa_id: empresaId }, "-generated_at", 100);
      const documents = await Promise.all((Array.isArray(rows) ? rows : []).map(documentMetadata));
      return Response.json({ documents });
    }

    const documentId = text(body?.documentId);
    if (!documentId) throw new ContractDocumentError(400, "Versão não informada.", "DOCUMENT_ID_REQUIRED");
    const document = await getLinkedDocument(entities, contractId, documentId, empresaId);
    const integrityValid = await verifyContractDocumentIntegrity(document);
    if (operation === "record_download" && !integrityValid) {
      throw new ContractDocumentError(
        409,
        "O download auditado desta versão está bloqueado porque a verificação de integridade divergiu do hash armazenado.",
        "DOCUMENT_INTEGRITY_DIVERGENT",
      );
    }
    let auditRecorded = true;
    if (operation === "record_download") {
      auditRecorded = await appendContractEvent(entities, {
        empresaId,
        action: "contract_pdf_downloaded", contractId, clientId: text(document.cliente_id), documentId,
        templateVersion: text(document.template_version), actor: actorId(user), timestamp: now().toISOString(), result: "success",
      }).then(() => true).catch(() => false);
    }
    return Response.json({
      document,
      integrity_status: integrityValid ? "valid" : "divergent",
      auditRecorded,
      warnings: !integrityValid
        ? ["Snapshot histórico preservado, mas a verificação pelo hash atual apresentou divergência. Não trate esta cópia como versão íntegra/original sem auditoria adicional."]
        : auditRecorded ? [] : ["O PDF foi disponibilizado, mas o evento de auditoria não foi registrado."],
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
