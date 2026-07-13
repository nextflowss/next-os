import { contratoService } from "@/services/contratos/contrato.service";
import { commandFailure, commandSuccess } from "@/services/core/command-result";

async function executeContratoCommand(context, execute) {
  try {
    return commandSuccess(await execute());
  } catch (error) {
    return commandFailure(error, context);
  }
}

export function criarContrato(payload) {
  return executeContratoCommand(
    { command: "CriarContrato", entity: "Contrato", operation: "create" },
    () => contratoService.create(payload),
  );
}

export function atualizarContrato(id, payload) {
  return executeContratoCommand(
    { command: "AtualizarContrato", entity: "Contrato", operation: "update" },
    () => contratoService.update(id, payload),
  );
}

export function excluirContrato(id) {
  return executeContratoCommand(
    { command: "ExcluirContrato", entity: "Contrato", operation: "delete" },
    () => contratoService.delete(id),
  );
}
