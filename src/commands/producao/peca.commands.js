import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { ServiceError } from "@/services/core/service-error";
import { pecaService } from "@/services/producao/peca.service";
import { isAvailableRoteiroTarget, isRoteiroCaptionBackfillTarget, planRoteiroTitleSync } from "@/services/producao/roteiro-title-sync.service";
import { attachProductionRecalculation } from "@/services/producao/production-state.service";

const PIECE_STATUSES = new Set(["briefing", "roteiro", "producao", "revisao_interna", "aguardando_aprovacao", "aprovado", "publicado", "cancelado"]);
const HUMAN_GATES = new Set(["aprovado", "publicado"]);

function workflowPieceStatus(status) {
  const value = String(status || "producao");
  if (["briefing", "roteiro", "revisao_interna"].includes(value)) return "producao";
  return value;
}

function executePecaCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "PecaConteudo", operation, recordId: id || "", auditContext }, execute, audit);
}

function pieceError(code, message) {
  return new ServiceError({ code, message, entity: "PecaConteudo", operation: "update", cause: undefined });
}

async function normalizePiecePatch(before, payload, auditOptions = {}, { creating = false, humanGate = false } = {}) {
  const patch = { ...payload };
  const currentStatus = workflowPieceStatus(before?.status_da_peca);
  const nextStatus = workflowPieceStatus(patch.status_da_peca ?? currentStatus);
  if (!PIECE_STATUSES.has(nextStatus)) throw pieceError("INVALID_PIECE_STATUS", "Status de entregável inválido.");
  if (auditOptions.origem === "central_ia" && HUMAN_GATES.has(nextStatus) && nextStatus !== currentStatus) {
    throw pieceError("HUMAN_CONFIRMATION_REQUIRED", "Aprovação e publicação exigem confirmação humana explícita.");
  }

  // Atualizar título, responsável, legenda ou arquivo não reenvia status:
  // o upload ou a automação pode tê-lo alterado após a leitura da tela.
  const hasExplicitStatus = creating || Object.prototype.hasOwnProperty.call(payload, "status_da_peca");
  if (hasExplicitStatus) {
    patch.status_da_peca = nextStatus;
    patch.publicado = nextStatus === "publicado";
    if (nextStatus === "publicado" && currentStatus !== "publicado") patch.data_publicacao_real = new Date().toISOString().slice(0, 10);
  }

  const explicitStatusChange = nextStatus !== currentStatus && (!creating || nextStatus !== "producao");
  if (explicitStatusChange) {
    const override = !humanGate && !HUMAN_GATES.has(nextStatus);
    patch.status_source = "manual";
    patch.status_override_ativo = override;
    patch.status_override_por = override ? await getAvailableUserIdentifier() : "";
    patch.status_override_em = override ? new Date().toISOString() : "";
  } else if (creating) {
    patch.status_source = "automatico";
    patch.status_override_ativo = false;
  }
  const merged = { ...before, ...patch };
  const statusTransition = creating || nextStatus !== currentStatus;
  if (statusTransition && ["aguardando_aprovacao", "aprovado", "publicado"].includes(nextStatus) && !String(merged.link_do_arquivo || "").trim()) {
    throw pieceError("PIECE_FINAL_FILE_REQUIRED", "Envie o arquivo final do entregável antes de avançar para aprovação ou publicação.");
  }
  if (statusTransition && nextStatus === "publicado" && currentStatus !== "aprovado") {
    throw pieceError("PIECE_APPROVAL_REQUIRED", "O entregável precisa estar aprovado antes de ser marcado como publicado.");
  }
  const required = [
    ["nome_peca", "título/tema"], ["cliente_id", "cliente"],
    ["tipo_de_peca", "formato"], ["status_da_peca", "status"], ["prazo", "prazo"],
    ["responsavel_id", "responsável"],
  ];
  const missing = required.find(([field]) => !String(merged[field] || "").trim());
  if (missing) throw pieceError("PIECE_REQUIRED_FIELD", `Informe ${missing[1]} do entregável.`);
  if (!String(merged.ciclo_mensal_id || "").trim() && !String(merged.projeto_id || "").trim()) {
    throw pieceError("PIECE_CONTEXT_REQUIRED", "Vincule o entregável a um ciclo ou projeto.");
  }
  return patch;
}

async function atualizarPecaAuditoria(command, id, payload, auditOptions = {}, options = {}) {
  /** @type {any} */ let before = null;
  const result = await executePecaCommand(command, "update", id, auditOptions, async () => {
    before = await pecaService.getById(id);
    return pecaService.update(id, await normalizePiecePatch(before, payload, auditOptions, options));
  }, async (_, context) => {
    const after = await pecaService.getById(id);
    const auditCommand = before?.status_override_ativo !== true && after?.status_override_ativo === true
      ? "production_status_override_enabled"
      : context.command;
    return auditoriaService.appendEntityEvent({ entity: "PecaConteudo", action: "update", before, after, command: auditCommand, context: context.auditContext });
  });
  if (auditOptions.deferProductionSync === true || (before?.projeto_id && !before?.ciclo_mensal_id)) return result;
  return attachProductionRecalculation(result, { pieceId: id, reason: options.reason || "piece_updated" });
}

export async function criarPeca(payload, auditOptions = {}) {
  const normalized = await normalizePiecePatch({}, payload, auditOptions, { creating: true });
  const result = await executePecaCommand("CriarPeca", "create", "", auditOptions, () => pecaService.create(normalized), async (created, context) => auditoriaService.appendEntityEvent({ entity: "PecaConteudo", action: "create", before: null, after: await pecaService.getById(created.id), command: context.command, context: context.auditContext }));
  if (auditOptions.deferProductionSync === true || (normalized.projeto_id && !normalized.ciclo_mensal_id)) return result;
  return attachProductionRecalculation(result, { pieceId: result?.data?.id, reason: "piece_created" });
}

export function atualizarPeca(id, payload, auditOptions = {}) {
  return atualizarPecaAuditoria("AtualizarPeca", id, payload, auditOptions);
}

export async function arquivarPeca(id, motivo = "", auditOptions = {}) {
  /** @type {any} */ let before = null;
  const result = await executePecaCommand("ArquivarPeca", "update", id, auditOptions, async () => {
    before = await pecaService.getById(id);
    return pecaService.update(id, { arquivado: true, arquivado_em: new Date().toISOString(), arquivado_por: await getAvailableUserIdentifier(), motivo_arquivamento: String(motivo || "").trim() });
  }, async (_, context) => auditoriaService.appendEntityEvent({ entity: "PecaConteudo", action: "update", before, after: await pecaService.getById(id), command: context.command, context: context.auditContext }));
  if (before?.projeto_id && !before?.ciclo_mensal_id) return result;
  return attachProductionRecalculation(result, { pieceId: id, reason: "piece_archived" });
}

export async function restaurarPeca(id, auditOptions = {}) {
  /** @type {any} */ let before = null;
  const result = await executePecaCommand("RestaurarPeca", "update", id, auditOptions, async () => {
    before = await pecaService.getById(id);
    return pecaService.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" });
  }, async (_, context) => auditoriaService.appendEntityEvent({ entity: "PecaConteudo", action: "update", before, after: await pecaService.getById(id), command: context.command, context: context.auditContext }));
  if (before?.projeto_id && !before?.ciclo_mensal_id) return result;
  return attachProductionRecalculation(result, { pieceId: id, reason: "piece_restored" });
}

export function confirmarAprovacaoPeca(id, auditOptions = {}) {
  return atualizarPecaAuditoria("ConfirmarAprovacaoPeca", id, { status_da_peca: "aprovado" }, auditOptions, { humanGate: true, reason: "piece_approval_human_confirmed" });
}

export function confirmarPublicacaoPeca(id, auditOptions = {}) {
  return atualizarPecaAuditoria("ConfirmarPublicacaoPeca", id, { status_da_peca: "publicado" }, auditOptions, { humanGate: true, reason: "piece_publication_human_confirmed" });
}

export function alterarPublicacaoPeca(id, publicado, auditOptions = {}) {
  return atualizarPecaAuditoria("AlterarPublicacaoPeca", id, { status_da_peca: publicado ? "publicado" : "aprovado" }, auditOptions, { humanGate: true, reason: publicado ? "piece_publication_human_confirmed" : "piece_publication_reopened" });
}

export async function sincronizarTitulosRoteiroDoCiclo(cicloId, videos, conversaId = "", auditOptions = {}) {
  if (!String(cicloId || "").trim()) {
    return { totalTitles: 0, totalCaptions: 0, updated: 0, preserved: 0, unchanged: 0, missing: 0, captionsUpdated: 0, captionsPreserved: 0, captionsUnchanged: 0, captionsMissing: 0, linked: 0, linkPreserved: 0 };
  }

  const pieces = await pecaService.listByCycle(cicloId);
  const normalizedConversationId = String(conversaId || "").trim();
  const eligiblePieces = pieces.filter((piece) => isAvailableRoteiroTarget(piece, normalizedConversationId));
  const plan = planRoteiroTitleSync(eligiblePieces, videos);
  const piecesById = new Map(eligiblePieces.map((piece) => [piece.id, piece]));
  const patchesByPiece = new Map();

  for (const update of plan.updates) {
    patchesByPiece.set(update.pieceId, { ...(patchesByPiece.get(update.pieceId) || {}), tema_titulo: update.title });
  }
  for (const update of plan.captionUpdates) {
    patchesByPiece.set(update.pieceId, { ...(patchesByPiece.get(update.pieceId) || {}), legenda_pronta: update.caption });
  }

  // Se os roteiros forem aprovados após o upload de algum Reel, não reescrever
  // o título, o arquivo nem o status já visível ao cliente. Preencher somente
  // a legenda ausente, mantendo a relação com a conversa aprovada.
  const fullSyncIds = new Set(eligiblePieces.map((piece) => piece.id));
  const allPiecesById = new Map(pieces.map((piece) => [piece.id, piece]));
  const captionPlan = planRoteiroTitleSync(pieces, videos);
  const lateCaptionUpdates = captionPlan.captionUpdates.filter((entry) => (
    !fullSyncIds.has(entry.pieceId)
    && isRoteiroCaptionBackfillTarget(allPiecesById.get(entry.pieceId), normalizedConversationId)
  ));
  for (const entry of lateCaptionUpdates) {
    const currentPiece = allPiecesById.get(entry.pieceId);
    patchesByPiece.set(entry.pieceId, {
      ...(patchesByPiece.get(entry.pieceId) || {}),
      legenda_pronta: entry.caption,
      ...(!String(currentPiece?.roteiro_conversa_id || "").trim()
        ? { roteiro_conversa_id: normalizedConversationId, status_roteiro: "gerado" }
        : {}),
    });
  }

  let linked = 0;
  let linkPreserved = 0;
  if (normalizedConversationId) {
    for (const association of plan.associations || []) {
      const currentPiece = piecesById.get(association.pieceId);
      const currentConversationId = String(currentPiece?.roteiro_conversa_id || "").trim();
      if (currentConversationId && currentConversationId !== normalizedConversationId) {
        linkPreserved += 1;
        continue;
      }
      patchesByPiece.set(association.pieceId, {
        ...(patchesByPiece.get(association.pieceId) || {}),
        roteiro_conversa_id: normalizedConversationId,
        status_roteiro: "gerado",
        roteiros_ia: JSON.stringify({
          status: "roteiros_gerados",
          ideias: [association.script],
        }),
      });
      linked += 1;
    }
  }

  for (const [pieceId, patch] of patchesByPiece.entries()) {
    await atualizarPecaAuditoria(
      "SincronizarRoteiroEntregavel",
      pieceId,
      patch,
      { ...auditOptions, deferProductionSync: true },
      { reason: "script_content_synced" },
    );
  }

  return {
    totalTitles: plan.totalTitles,
    totalCaptions: plan.totalCaptions,
    updated: plan.updates.length,
    preserved: plan.preserved.length,
    unchanged: plan.unchanged.length,
    missing: plan.missing.length,
    captionsUpdated: plan.captionUpdates.length + lateCaptionUpdates.length,
    captionsPreserved: plan.captionPreserved.length,
    captionsUnchanged: plan.captionUnchanged.length,
    captionsMissing: plan.captionMissing.length,
    linked,
    linkPreserved,
  };
}

export async function vincularPdfProducaoRoteiroAoPacote(cicloId, conversaId, pdf = {}, auditOptions = {}) {
  const normalizedCycleId = String(cicloId || "").trim();
  const normalizedConversationId = String(conversaId || "").trim();
  const pdfUrl = String(pdf?.webViewLink || pdf?.url || "").trim();
  const pdfFileId = String(pdf?.fileId || "").trim();
  const savedAt = String(pdf?.savedAt || new Date().toISOString()).trim();

  if (!normalizedCycleId || !normalizedConversationId || !pdfUrl) {
    return { updated: 0 };
  }

  const pieces = await pecaService.listByCycle(normalizedCycleId);
  const targets = pieces.filter((piece) => piece?.arquivado !== true
    && piece?.status_da_peca !== "cancelado"
    && String(piece?.roteiro_conversa_id || "").trim() === normalizedConversationId);

  for (const piece of targets) {
    await atualizarPecaAuditoria(
      "VincularPdfProducaoRoteiroPacote",
      piece.id,
      {
        roteiro_drive_url: pdfUrl,
        roteiro_drive_file_id: pdfFileId,
        roteiro_drive_saved_at: savedAt,
      },
      { ...auditOptions, deferProductionSync: true },
      { reason: "script_production_pdf_linked" },
    );
  }

  return { updated: targets.length };
}

export async function salvarRoteirosGeradosPeca(id, roteiros, conversaId = "", auditOptions = {}) {
  let before;
  const result = await executePecaCommand("SalvarRoteirosGeradosPeca", "update", id, auditOptions, async () => {
    before = await pecaService.getById(id);
    return pecaService.update(id, {
      roteiros_ia: JSON.stringify(roteiros),
      status_roteiro: "gerado",
      ...(conversaId ? { roteiro_conversa_id: conversaId } : {}),
    });
  }, async (_, context) => auditoriaService.appendEntityEvent({ entity: "PecaConteudo", action: "update", before, after: await pecaService.getById(id), command: context.command, context: context.auditContext }));
  return attachProductionRecalculation(result, { pieceId: id, reason: "piece_script_generated" });
}
