// Diagnosticos operacionais sanitizados. Nao armazena URLs, tokens,
// mensagens do servidor sem triagem, arquivos, cabecalhos ou pilhas completas.
export const DIAGNOSTIC_LEVELS = ["critico", "erro", "aviso", "info"] as const;
export const DIAGNOSTIC_STATES = ["aberto", "investigando", "resolvido"] as const;

export function diagnosticText(value: unknown, max = 180) {
  return String(value ?? "").trim().replace(/[\r\n\t]/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);
}

export function diagnosticCode(value: unknown, fallback = "UNKNOWN_ERROR") {
  return diagnosticText(value, 90).replace(/[^a-zA-Z0-9_.:-]/g, "_") || fallback;
}

export function diagnosticMessage(value: unknown) {
  let message = diagnosticText(value, 350);
  if (!message) return "Falha sem descricao recebida.";
  // Mensagens de terceiros nao sao confiaveis: nunca registrar segredos.
  if (/token|api.?key|bearer|authorization|client.?secret|password|senha|private.?key|cookie|credencial|refresh.?token/i.test(message)) {
    return "Erro de integracao. Detalhes potencialmente sensiveis foram ocultados.";
  }
  message = message
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[email]")
    .replace(/\b[A-Za-z0-9_-]{38,}\b/g, "[identificador]")
    .replace(/\b\d{11,}\b/g, "[numero]");
  return message.slice(0, 350);
}

const CONTEXT_ALLOWED = new Set([
  "attempt", "fileSizeBytes", "fileCount", "mimeCategory", "online",
  "visibility", "phase", "httpMethod", "uploadMode", "retryable",
  "browser", "isMobile", "googleStatus", "googleReason", "source",
  "networkCategory", "fileSizeBucket", "elapsedMs",
]);

export function safeDiagnosticContext(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const result: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!CONTEXT_ALLOWED.has(key)) continue;
    if (typeof value === "boolean") result[key] = value;
    else if (typeof value === "number" && Number.isFinite(value)) result[key] = Math.round(value);
    else if (typeof value === "string") {
      const v = diagnosticText(value, 70);
      if (key === "mimeCategory" && !["video", "image", "application", "other"].includes(v)) continue;
      if (["googleReason", "networkCategory", "source", "browser", "phase", "uploadMode", "visibility", "httpMethod"].includes(key)) result[key] = diagnosticCode(v);
    }
  }
  return result;
}

export function diagnosticFingerprint(input: any) {
  return [
    diagnosticCode(input.modulo), diagnosticCode(input.operacao),
    diagnosticCode(input.codigo), diagnosticCode(input.etapa, "-"),
    diagnosticCode(input.referencia_tipo, "-"),
    diagnosticCode(input.referencia_id, "-"),
  ].join("|").slice(0, 580);
}

export async function appendDiagnosticEvent(input: {
  entities: any;
  empresaId: string;
  usuarioId?: string;
  now?: Date;
  data: Record<string, any>;
}) {
  const { entities, empresaId } = input;
  if (!entities?.EventoDiagnostico || !empresaId) return null;
  const now = input.now instanceof Date ? input.now : new Date();
  const data = input.data || {};
  const fingerprint = diagnosticFingerprint(data);
  const severity = DIAGNOSTIC_LEVELS.includes(data.severidade) ? data.severidade : "erro";
  const correlationId = diagnosticCode(data.correlation_id || crypto.randomUUID?.() || String(Date.now()), "diag");
  const normalized = {
    empresa_id: empresaId,
    severidade: severity,
    modulo: diagnosticCode(data.modulo, "sistema").slice(0, 70),
    operacao: diagnosticCode(data.operacao, "desconhecida").slice(0, 90),
    codigo: diagnosticCode(data.codigo),
    mensagem: diagnosticMessage(data.mensagem),
    origem: diagnosticCode(data.origem, "backend"),
    etapa: diagnosticCode(data.etapa, "-"),
    rota: diagnosticText(data.rota, 130).split("?")[0].replace(/[^a-zA-Z0-9/_-]/g, ""),
    http_status: Math.min(599, Math.max(0, Number(data.http_status || 0))),
    google_status: Math.min(599, Math.max(0, Number(data.google_status || 0))),
    google_motivo: diagnosticCode(data.google_motivo, "-"),
    referencia_tipo: diagnosticCode(data.referencia_tipo, "-"),
    referencia_id: diagnosticCode(data.referencia_id, "-"),
    correlation_id: correlationId,
    fingerprint,
    contexto: JSON.stringify(safeDiagnosticContext(data.contexto)),
    usuario_id: diagnosticCode(input.usuarioId, "-"),
    ultima_ocorrencia: now.toISOString(),
  };
  // Agrupa repetições da MESMA empresa/etapa. Eventos resolvidos nao sao
  // reabertos silenciosamente: nova falha abre novo evento.
  const candidates = await entities.EventoDiagnostico.filter(
    { empresa_id: empresaId, fingerprint },
    "-ultima_ocorrencia", 10,
  ).catch(() => []);
  const current = Array.isArray(candidates)
    ? candidates.find((item: any) => item?.status !== "resolvido") || null : null;
  if (current?.id && now.getTime() - new Date(current.ultima_ocorrencia || 0).getTime() < 10 * 60 * 1000) {
    // Backend e interface podem relatar a mesma tentativa. Nao duplicar.
    if (String(current.correlation_id || "") === correlationId) return current;
    return entities.EventoDiagnostico.update(current.id, {
      ocorrencias: Math.min(999999, Math.max(1, Number(current.ocorrencias || 1)) + 1),
      ultima_ocorrencia: now.toISOString(),
      ...(severity === "critico" ? { severidade: "critico" } : {}),
    });
  }
  return entities.EventoDiagnostico.create({
    ...normalized,
    status: "aberto",
    ocorrencias: 1,
    primeira_ocorrencia: now.toISOString(),
    observacao_admin: "",
  });
}
