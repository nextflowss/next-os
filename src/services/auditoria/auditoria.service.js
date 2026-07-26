import { base44 } from "@/api/base44Client";

const AUDITED_ENTITY = "Trabalho";
const AUDIT_POLICY_VERSION = "trabalho-v1";
const ORIGINS = new Set(["usuario", "central_ia", "automacao", "agente", "funcao_backend"]);

const SAFE_TRABALHO_FIELDS = [
  "id",
  "cliente_id",
  "nome_do_trabalho",
  "slug",
  "categoria",
  "destaque_home",
  "visivel_no_site",
  "ordem_exibicao",
];

const REDACTED_CONTENT_FIELDS = [
  "resumo",
  "desafio",
  "solucao",
  "servicos_prestados",
  "materiais_produzidos",
  "resultados",
  "capa",
  "galeria",
];

function createCorrelationId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `audit-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function sortForCanonicalJson(value) {
  if (Array.isArray(value)) return value.map(sortForCanonicalJson);
  if (!value || typeof value !== "object") return value;

  return Object.keys(value)
    .sort()
    .reduce((result, key) => {
      result[key] = sortForCanonicalJson(value[key]);
      return result;
    }, {});
}

function canonicalStringify(value) {
  return JSON.stringify(sortForCanonicalJson(value));
}

export function sanitizeTrabalhoSnapshot(record) {
  if (!record) return null;

  const snapshot = SAFE_TRABALHO_FIELDS.reduce((result, field) => {
    if (record[field] !== undefined) result[field] = record[field];
    return result;
  }, {});

  const redactedFields = REDACTED_CONTENT_FIELDS.filter((field) => {
    const value = record[field];
    return typeof value === "string" && value.trim().length > 0;
  });

  return {
    ...snapshot,
    campos_com_conteudo_redigido: redactedFields.sort(),
    politica_redacao: AUDIT_POLICY_VERSION,
  };
}

async function getAvailableUserIdentifier() {
  const user = await base44.auth.me();
  if (user?.id) return user.id;
  if (!user?.email) return "";

  const [localPart, domain] = user.email.split("@");
  if (!domain) return "usuario-autenticado";
  return `${localPart.slice(0, 1)}***@${domain}`;
}

export function createAuditContext(context = {}) {
  return {
    origem: ORIGINS.has(context.origem) ? context.origem : "usuario",
    correlationId: context.correlationId || createCorrelationId(),
    causationId: context.causationId || "",
  };
}

export const auditoriaService = {
  async appendTrabalhoEvent({
    action,
    before,
    after,
    command,
    context,
  }) {
    const registroId = after?.id || before?.id;
    if (!registroId) throw new Error("O evento de Trabalho exige registro_id.");

    const usuarioId = await getAvailableUserIdentifier();
    return base44.entities.EventoSistema.create({
      entidade: AUDITED_ENTITY,
      registro_id: registroId,
      acao: action,
      dados_anteriores: canonicalStringify(sanitizeTrabalhoSnapshot(before)),
      dados_posteriores: canonicalStringify(sanitizeTrabalhoSnapshot(after)),
      usuario_id: usuarioId,
      origem: context.origem,
      comando: command,
      correlation_id: context.correlationId,
      causation_id: context.causationId,
      status_processamento: "nao_aplicavel",
      processado_pelo_agente: false,
      erro_processamento: "",
      data_evento: new Date().toISOString(),
    });
  },
};
