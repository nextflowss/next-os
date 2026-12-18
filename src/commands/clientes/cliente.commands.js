import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { clienteService } from "@/services/clientes/cliente.service";

function executeClienteCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "Cliente", operation, recordId: id || "", auditContext }, execute, audit);
}

function validateClientLifecycle(record) {
  if (String(record?.status || "lead") !== "ativo") return;

  const tipoPessoa = String(record?.tipo_pessoa || "pf");
  const missing = [];
  if (!String(record?.nome || "").trim()) missing.push("nome");
  if (tipoPessoa === "pf" && !String(record?.cpf || "").trim()) missing.push("CPF");
  if (tipoPessoa === "pj") {
    if (!String(record?.razao_social || "").trim()) missing.push("razão social");
    if (!String(record?.nome_fantasia || "").trim()) missing.push("nome fantasia");
    if (!String(record?.cnpj || "").trim()) missing.push("CNPJ");
  }
  for (const [field, label] of [["cep", "CEP"], ["rua", "rua"], ["numero", "número"], ["cidade", "cidade"], ["estado", "estado"]]) {
    if (!String(record?.[field] || "").trim()) missing.push(label);
  }
  if (!String(record?.telefone_whatsapp || "").trim() && !String(record?.email || "").trim()) {
    missing.push("telefone/WhatsApp ou e-mail");
  }

  if (missing.length) {
    throw new Error(`Complete os dados para ativar o cliente: ${missing.join(", ")}.`);
  }
}

export function criarCliente(payload, auditOptions = {}, commandId = undefined) {
  validateClientLifecycle(payload);
  return executeClienteCommand("CriarCliente", "create", "", auditOptions, () => clienteService.create(payload, commandId), async (created, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "create", before: null, after: await clienteService.getById(created.id), command: context.command, context: context.auditContext }));
}

export function atualizarCliente(id, payload, auditOptions = {}, commandId = undefined, expectedRevision = undefined) {
  let before;
  return executeClienteCommand("AtualizarCliente", "update", id, auditOptions, async () => {
    before = await clienteService.getById(id);
    validateClientLifecycle({ ...before, ...payload });
    return clienteService.update(id, payload, commandId, expectedRevision);
  }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "update", before, after: clienteService.getById(id), command: context.command, context: context.auditContext }));
}

export function arquivarCliente(id, motivo = "", auditOptions = {}, nativeIntent = null) {
  if (nativeIntent) {
    return executeClienteCommand("ArquivarCliente", "update", id, auditOptions,
      () => clienteService.archiveNative({ ...nativeIntent, id }),
      () => { throw new Error("O arquivamento nativo precisa ser auditado pelo servidor."); }
    );
  }
  let before;
  return executeClienteCommand("ArquivarCliente", "update", id, auditOptions, async () => { before = await clienteService.getById(id); return clienteService.update(id, { arquivado: true, arquivado_em: new Date().toISOString(), arquivado_por: await getAvailableUserIdentifier(), motivo_arquivamento: String(motivo || "").trim() }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "update", before, after: clienteService.getById(id), command: context.command, context: context.auditContext }));
}
export function restaurarCliente(id, auditOptions = {}, nativeIntent = null) {
  if (nativeIntent) {
    return executeClienteCommand("RestaurarCliente", "update", id, auditOptions,
      () => clienteService.restoreNative({ ...nativeIntent, id }),
      () => { throw new Error("A restauração nativa precisa ser auditada pelo servidor."); }
    );
  }
  let before; return executeClienteCommand("RestaurarCliente", "update", id, auditOptions, async () => { before = await clienteService.getById(id); return clienteService.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "update", before, after: clienteService.getById(id), command: context.command, context: context.auditContext })); }
