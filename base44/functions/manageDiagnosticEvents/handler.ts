import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import {
  appendDiagnosticEvent, diagnosticCode, diagnosticMessage, diagnosticText,
} from "../../shared/diagnostic-events.ts";

export type DiagnosticEventsDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
  log?: (value: Record<string, unknown>) => void;
};

const defaultDependencies: DiagnosticEventsDependencies = {
  createClient: createClientFromRequest,
};

class DiagnosticError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

const ALLOWED_STATUS = new Set(["aberto", "investigando", "resolvido"]);
const ALLOWED_SEVERITY = new Set(["critico", "erro", "aviso", "info"]);

function requestData(body: any) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new DiagnosticError(400, "Dados do evento inválidos.", "INVALID_DIAGNOSTIC_DATA");
  }
  if (JSON.stringify(body).length > 6000) {
    throw new DiagnosticError(413, "Dados técnicos muito extensos.", "DIAGNOSTIC_PAYLOAD_TOO_LARGE");
  }
  const modulo = diagnosticCode(body.modulo, "").slice(0, 70);
  const operacao = diagnosticCode(body.operacao, "").slice(0, 90);
  if (!modulo || !operacao) {
    throw new DiagnosticError(400, "Módulo e operação são obrigatórios.", "DIAGNOSTIC_FIELDS_REQUIRED");
  }
  return {
    modulo,
    operacao,
    codigo: diagnosticCode(body.codigo),
    severidade: ALLOWED_SEVERITY.has(body.severidade) ? body.severidade : "erro",
    mensagem: diagnosticMessage(body.mensagem),
    origem: diagnosticCode(body.origem || "interface").slice(0, 60),
    etapa: diagnosticCode(body.etapa || "-"),
    rota: diagnosticText(body.rota || "", 130),
    http_status: Number(body.http_status || 0),
    google_status: Number(body.google_status || 0),
    google_motivo: diagnosticCode(body.google_motivo || "-"),
    referencia_tipo: diagnosticCode(body.referencia_tipo || "-"),
    referencia_id: diagnosticCode(body.referencia_id || "-"),
    correlation_id: diagnosticCode(body.correlation_id || "", ""),
    contexto: body.contexto,
  };
}

function publicRow(row: any) {
  return {
    id: row.id,
    severidade: row.severidade, status: row.status,
    modulo: row.modulo, operacao: row.operacao, codigo: row.codigo,
    mensagem: row.mensagem, origem: row.origem, etapa: row.etapa,
    http_status: row.http_status, google_status: row.google_status,
    google_motivo: row.google_motivo,
    referencia_tipo: row.referencia_tipo, referencia_id: row.referencia_id,
    correlation_id: row.correlation_id, ocorrencias: row.ocorrencias,
    rota: row.rota, contexto: row.contexto,
    primeira_ocorrencia: row.primeira_ocorrencia, ultima_ocorrencia: row.ultima_ocorrencia,
    resolvido_em: row.resolvido_em, observacao_admin: row.observacao_admin,
  };
}

export async function handleRequest(request: Request, deps: DiagnosticEventsDependencies = defaultDependencies): Promise<Response> {
  const base44 = deps.createClient(request);
  try {
    const user = await base44.auth.me();
    if (!user) throw new DiagnosticError(401, "Entre novamente no Next OS.", "UNAUTHORIZED");
    let body: any;
    try { body = await request.json(); } catch {
      throw new DiagnosticError(400, "Solicitação inválida.", "INVALID_JSON");
    }
    const entities = base44.asServiceRole.entities;
    const access = await resolveAccessProfile(user, entities, {
      allowBootstrap: false, touchLastAccess: false, empresaId: String(body?.empresaId || ""),
    });
    const profile = access.rawProfile;
    const empresaId = String(profile?.empresa_id || "").trim();
    if (!access.allowed || !empresaId || profile?.status !== "ativo") {
      throw new DiagnosticError(403, "Acesso não autorizado.", "FORBIDDEN");
    }
    const operation = diagnosticCode(body?.operation, "");
    if (operation === "report") {
      const data = requestData(body?.event);
      // Eventos somente do tenant autenticado; id de empresa e usuario nunca
      // sao aceitos do navegador.
      const recorded = await appendDiagnosticEvent({
        entities, empresaId, usuarioId: String(user?.id || ""),
        now: deps.now?.() || new Date(), data,
      });
      if (!recorded?.id) throw new DiagnosticError(503, "O registro do evento está temporariamente indisponível.", "DIAGNOSTIC_WRITE_FAILED");
      return Response.json({ ok: true, eventId: recorded.id });
    }

    if (normalizeRole(profile?.papel) !== "admin") {
      throw new DiagnosticError(403, "A Central de Eventos é exclusiva dos administradores.", "DIAGNOSTIC_ADMIN_REQUIRED");
    }
    if (operation === "list") {
      const rows = await entities.EventoDiagnostico.filter({
        empresa_id: empresaId,
      }, "-ultima_ocorrencia", 300);
      const allowedRows = (Array.isArray(rows) ? rows : [])
        .filter((item: any) => String(item.empresa_id || "") === empresaId);
      const state = diagnosticCode(body?.status || "", "");
      const severity = diagnosticCode(body?.severidade || "", "");
      const moduleName = diagnosticCode(body?.modulo || "", "");
      const filtered = allowedRows.filter((row: any) =>
        (!state || state === "todos" || row.status === state)
        && (!severity || severity === "todos" || row.severidade === severity)
        && (!moduleName || moduleName === "todos" || row.modulo === moduleName)
      );
      return Response.json({ ok: true, events: filtered.slice(0, 200).map(publicRow), totalReturned: filtered.length, truncated: allowedRows.length >= 300 });
    }
    if (operation === "set_status") {
      const id = diagnosticCode(body?.id, "");
      const status = diagnosticCode(body?.status, "");
      if (!id || !ALLOWED_STATUS.has(status)) throw new DiagnosticError(400, "Status inválido.", "INVALID_DIAGNOSTIC_STATUS");
      const current = await entities.EventoDiagnostico.get(id).catch(() => null);
      if (!current || String(current.empresa_id || "") !== empresaId) {
        throw new DiagnosticError(404, "Evento não encontrado.", "DIAGNOSTIC_NOT_FOUND");
      }
      const note = diagnosticMessage(body?.observacao_admin || "");
      const updated = await entities.EventoDiagnostico.update(id, {
        status,
        observacao_admin: note === "Falha sem descricao recebida." ? "" : note.slice(0, 350),
        ...(status === "resolvido" ? {
          resolvido_em: (deps.now?.() || new Date()).toISOString(),
          resolvido_por: String(user.id || ""),
        } : {}),
      });
      return Response.json({ ok: true, event: publicRow(updated) });
    }
    throw new DiagnosticError(400, "Operação de diagnóstico não reconhecida.", "INVALID_DIAGNOSTIC_OPERATION");
  } catch (caught) {
    const failure = caught instanceof DiagnosticError ? caught
      : new DiagnosticError(503, "A Central de Eventos está temporariamente indisponível.", "DIAGNOSTIC_BACKEND_ERROR");
    deps.log?.({ function: "manageDiagnosticEvents", code: failure.code, status: failure.status });
    return Response.json({ error: failure.message, code: failure.code }, { status: failure.status });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
