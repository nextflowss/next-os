import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { pecaService } from "@/services/producao/peca.service";

function executePecaCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "PecaConteudo", operation, recordId: id || "", auditContext }, execute, audit);
}

function atualizarPecaAuditoria(command, id, payload, auditOptions = {}) {
  let before;
  return executePecaCommand(command, "update", id, auditOptions, async () => { before = await pecaService.getById(id); return pecaService.update(id, payload); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "PecaConteudo", action: "update", before, after: pecaService.getById(id), command: context.command, context: context.auditContext }));
}

export function criarPeca(payload, auditOptions = {}) {
  return executePecaCommand("CriarPeca", "create", "", auditOptions, () => pecaService.create(payload), async (created, context) => auditoriaService.appendEntityEvent({ entity: "PecaConteudo", action: "create", before: null, after: await pecaService.getById(created.id), command: context.command, context: context.auditContext }));
}

export function atualizarPeca(id, payload, auditOptions = {}) { return atualizarPecaAuditoria("AtualizarPeca", id, payload, auditOptions); }

export function arquivarPeca(id, motivo = "", auditOptions = {}) {
  let before;
  return executePecaCommand("ArquivarPeca", "update", id, auditOptions, async () => { before = await pecaService.getById(id); return pecaService.update(id, { arquivado: true, arquivado_em: new Date().toISOString(), arquivado_por: await getAvailableUserIdentifier(), motivo_arquivamento: String(motivo || "").trim() }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "PecaConteudo", action: "update", before, after: pecaService.getById(id), command: context.command, context: context.auditContext }));
}
export function restaurarPeca(id, auditOptions = {}) { let before; return executePecaCommand("RestaurarPeca", "update", id, auditOptions, async () => { before = await pecaService.getById(id); return pecaService.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "PecaConteudo", action: "update", before, after: pecaService.getById(id), command: context.command, context: context.auditContext })); }

export function alterarPublicacaoPeca(id, publicado, auditOptions = {}) {
  return atualizarPecaAuditoria("AlterarPublicacaoPeca", id, { publicado, status_da_peca: publicado ? "publicado" : "aprovado" }, auditOptions);
}

export function salvarRoteirosGeradosPeca(id, roteiros, conversaId = "", auditOptions = {}) {
  return atualizarPecaAuditoria("SalvarRoteirosGeradosPeca", id, {
    roteiros_ia: JSON.stringify(roteiros),
    status_roteiro: "gerado",
    ...(conversaId ? { roteiro_conversa_id: conversaId } : {}),
  }, auditOptions);
}
