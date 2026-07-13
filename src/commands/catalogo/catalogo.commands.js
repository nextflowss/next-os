import { commandFailure, commandSuccess } from "@/services/core/command-result";
import { catalogoService } from "@/services/catalogo/catalogo.service";

async function executeCatalogoCommand(context, execute) {
  try {
    return commandSuccess(await execute());
  } catch (error) {
    return commandFailure(error, context);
  }
}

export function criarProdutoOferta(payload) {
  return executeCatalogoCommand(
    { command: "CriarProdutoOferta", entity: "Catalogo", operation: "create" },
    () => catalogoService.create(payload),
  );
}

export function atualizarProdutoOferta(id, payload) {
  return executeCatalogoCommand(
    { command: "AtualizarProdutoOferta", entity: "Catalogo", operation: "update" },
    () => catalogoService.update(id, payload),
  );
}

export function excluirProdutoOferta(id) {
  return executeCatalogoCommand(
    { command: "ExcluirProdutoOferta", entity: "Catalogo", operation: "delete" },
    () => catalogoService.delete(id),
  );
}
