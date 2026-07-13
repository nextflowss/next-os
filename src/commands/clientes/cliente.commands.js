import { clienteService } from "@/services/clientes/cliente.service";
import { commandFailure, commandSuccess } from "@/services/core/command-result";

async function executeClienteCommand(context, execute) {
  try {
    return commandSuccess(await execute());
  } catch (error) {
    return commandFailure(error, context);
  }
}

export function criarCliente(payload) {
  return executeClienteCommand(
    { command: "CriarCliente", entity: "Cliente", operation: "create" },
    () => clienteService.create(payload),
  );
}

export function atualizarCliente(id, payload) {
  return executeClienteCommand(
    { command: "AtualizarCliente", entity: "Cliente", operation: "update" },
    () => clienteService.update(id, payload),
  );
}

export function excluirCliente(id) {
  return executeClienteCommand(
    { command: "ExcluirCliente", entity: "Cliente", operation: "delete" },
    () => clienteService.delete(id),
  );
}
