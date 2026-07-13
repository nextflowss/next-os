import { commandFailure, commandSuccess } from "@/services/core/command-result";
import { pecaService } from "@/services/producao/peca.service";

async function executePecaCommand(context, execute) {
  try {
    return commandSuccess(await execute());
  } catch (error) {
    return commandFailure(error, context);
  }
}

export function criarPeca(payload) {
  return executePecaCommand(
    { command: "CriarPeca", entity: "PecaConteudo", operation: "create" },
    () => pecaService.create(payload),
  );
}

export function atualizarPeca(id, payload) {
  return executePecaCommand(
    { command: "AtualizarPeca", entity: "PecaConteudo", operation: "update" },
    () => pecaService.update(id, payload),
  );
}

export function excluirPeca(id) {
  return executePecaCommand(
    { command: "ExcluirPeca", entity: "PecaConteudo", operation: "delete" },
    () => pecaService.delete(id),
  );
}

export function alterarPublicacaoPeca(id, publicado) {
  return executePecaCommand(
    { command: "AlterarPublicacaoPeca", entity: "PecaConteudo", operation: "update" },
    () => pecaService.update(id, {
      publicado,
      status_da_peca: publicado ? "publicado" : "aprovado",
    }),
  );
}

export function salvarRoteirosGeradosPeca(id, roteiros) {
  return executePecaCommand(
    { command: "SalvarRoteirosGeradosPeca", entity: "PecaConteudo", operation: "update" },
    () => pecaService.update(id, {
      roteiros_ia: JSON.stringify(roteiros),
      status_roteiro: "gerado",
    }),
  );
}
