import { commandFailure, commandSuccess } from "@/services/core/command-result";
import { trabalhoService } from "@/services/portfolio/trabalho.service";

async function executeTrabalhoCommand(context, execute) {
  try {
    return commandSuccess(await execute());
  } catch (error) {
    return commandFailure(error, context);
  }
}

export function criarTrabalho(payload) {
  return executeTrabalhoCommand(
    { command: "CriarTrabalho", entity: "Trabalho", operation: "create" },
    () => trabalhoService.create(payload),
  );
}

export function atualizarTrabalho(id, payload) {
  return executeTrabalhoCommand(
    { command: "AtualizarTrabalho", entity: "Trabalho", operation: "update" },
    () => trabalhoService.update(id, payload),
  );
}

export function excluirTrabalho(id) {
  return executeTrabalhoCommand(
    { command: "ExcluirTrabalho", entity: "Trabalho", operation: "delete" },
    () => trabalhoService.delete(id),
  );
}
