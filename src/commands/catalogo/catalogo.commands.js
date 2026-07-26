import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { catalogoService } from "@/services/catalogo/catalogo.service";

function executeCatalogoCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  const context = { command, entity: "Catalogo", operation, recordId: id || "", auditContext };
  return executeAuditedEntityCommand(context, execute, audit);
}

export function criarProdutoOferta(payload, auditOptions = {}) {
  return executeCatalogoCommand(
    "CriarProdutoOferta", "create", "", auditOptions,
    () => catalogoService.create(payload),
    async (created, context) => auditoriaService.appendEntityEvent({ entity: "Catalogo", action: "create", before: null, after: await catalogoService.getById(created.id), command: context.command, context: context.auditContext }),
  );
}

export function atualizarProdutoOferta(id, payload, auditOptions = {}) {
  let before;
  return executeCatalogoCommand(
    "AtualizarProdutoOferta", "update", id, auditOptions,
    async () => { before = await catalogoService.getById(id); return catalogoService.update(id, payload); },
    (_, context) => auditoriaService.appendEntityEvent({ entity: "Catalogo", action: "update", before, after: catalogoService.getById(id), command: context.command, context: context.auditContext }),
  );
}

export function arquivarProdutoOferta(id, motivo = "", auditOptions = {}) {
  let before;
  return executeCatalogoCommand(
    "ArquivarProdutoOferta", "update", id, auditOptions,
    async () => {
      before = await catalogoService.getById(id);
      const arquivadoPor = await getAvailableUserIdentifier();
      return catalogoService.update(id, {
        arquivado: true,
        arquivado_em: new Date().toISOString(),
        arquivado_por: arquivadoPor,
        motivo_arquivamento: String(motivo || "").trim(),
      });
    },
    async (_, context) => auditoriaService.appendEntityEvent({ entity: "Catalogo", action: "update", before, after: await catalogoService.getById(id), command: context.command, context: context.auditContext }),
  );
}

export function restaurarProdutoOferta(id, auditOptions = {}) {
  let before;
  return executeCatalogoCommand(
    "RestaurarProdutoOferta", "update", id, auditOptions,
    async () => {
      before = await catalogoService.getById(id);
      return catalogoService.update(id, {
        arquivado: false,
        arquivado_em: "",
        arquivado_por: "",
        motivo_arquivamento: "",
      });
    },
    async (_, context) => auditoriaService.appendEntityEvent({ entity: "Catalogo", action: "update", before, after: await catalogoService.getById(id), command: context.command, context: context.auditContext }),
  );
}
