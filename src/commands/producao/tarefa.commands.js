import { commandFailure, commandSuccess } from "@/services/core/command-result";
import { tarefaService } from "@/services/producao/tarefa.service";

async function executeTarefaCommand(context, execute) {
  try {
    return commandSuccess(await execute());
  } catch (error) {
    return commandFailure(error, context);
  }
}

export function criarTarefa(payload) {
  return executeTarefaCommand(
    { command: "CriarTarefa", entity: "Tarefa", operation: "create" },
    () => tarefaService.create(payload),
  );
}

export function atualizarTarefa(id, payload) {
  return executeTarefaCommand(
    { command: "AtualizarTarefa", entity: "Tarefa", operation: "update" },
    () => tarefaService.update(id, payload),
  );
}

export function excluirTarefa(id) {
  return executeTarefaCommand(
    { command: "ExcluirTarefa", entity: "Tarefa", operation: "delete" },
    () => tarefaService.delete(id),
  );
}

export function concluirTarefa(id) {
  return executeTarefaCommand(
    { command: "ConcluirTarefa", entity: "Tarefa", operation: "update" },
    () => tarefaService.update(id, { concluida: true, status: "concluida" }),
  );
}

export function reabrirTarefa(id) {
  return executeTarefaCommand(
    { command: "ReabrirTarefa", entity: "Tarefa", operation: "update" },
    () => tarefaService.update(id, { concluida: false, status: "pendente" }),
  );
}
