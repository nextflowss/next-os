import { cicloService } from "@/services/ciclos/ciclo.service";
import { commandFailure, commandSuccess } from "@/services/core/command-result";

async function executeCicloCommand(context, execute) {
  try {
    return commandSuccess(await execute());
  } catch (error) {
    return commandFailure(error, context);
  }
}

export function criarCiclo(payload) {
  return executeCicloCommand(
    { command: "CriarCiclo", entity: "CicloMensal", operation: "create" },
    () => cicloService.create(payload),
  );
}

export function atualizarCiclo(id, payload) {
  return executeCicloCommand(
    { command: "AtualizarCiclo", entity: "CicloMensal", operation: "update" },
    () => cicloService.update(id, payload),
  );
}

export function excluirCiclo(id) {
  return executeCicloCommand(
    { command: "ExcluirCiclo", entity: "CicloMensal", operation: "delete" },
    () => cicloService.delete(id),
  );
}
