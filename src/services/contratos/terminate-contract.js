import { arquivarContrato, atualizarContrato } from "@/commands/contratos/contrato.commands";
import { archiveCycleCascade } from "@/commands/ciclos/ciclo.commands";
import { atualizarRegistroFinanceiro, criarRegistroFinanceiro } from "@/commands/financeiro/financeiro.commands";
import { authorizedDataService } from "@/services/access/access.service";
import { unwrapCommandResult } from "@/services/core/command-result";
import { calculateTerminationPreview } from "./contract-termination";

export async function previewContractTermination(contract, product, requestDate) {
  const financeItems = await authorizedDataService.listRelatedRecords("Financeiro", "contrato_id", contract.id, "data_vencimento");
  return calculateTerminationPreview({ contract, product, financeItems, requestDate });
}

async function archiveProjectGraph(project, requestDate) {
  const [tasks, pieces, agenda] = await Promise.all([
    authorizedDataService.listRelatedRecords("Tarefa", "projeto_id", project.id, "ordem"),
    authorizedDataService.listRelatedRecords("PecaConteudo", "projeto_id", project.id, "ordem_da_peca"),
    authorizedDataService.listRelatedRecords("Agenda", "projeto_id", project.id, "data"),
  ]);
  const reason = `Contrato encerrado em ${requestDate}.`;
  await Promise.all([
    ...tasks.filter((item) => item.arquivado !== true).map((item) => authorizedDataService.command("Tarefa", "archive", { id: item.id, reason })),
    ...pieces.filter((item) => item.arquivado !== true).map((item) => authorizedDataService.command("PecaConteudo", "archive", { id: item.id, reason })),
    ...agenda.filter((item) => item.arquivado !== true).map((item) => authorizedDataService.command("Agenda", "archive", { id: item.id, reason })),
  ]);
  if (project.arquivado !== true) await authorizedDataService.command("Projeto", "archive", { id: project.id, reason });
}

export async function applyContractTermination({ contract, product, requestDate, reason = "" }) {
  const [financeItems, cycles, projects] = await Promise.all([
    authorizedDataService.listRelatedRecords("Financeiro", "contrato_id", contract.id, "data_vencimento"),
    authorizedDataService.listRelatedRecords("CicloMensal", "contrato_id", contract.id, "-created_date"),
    authorizedDataService.listRelatedRecords("Projeto", "contrato_id", contract.id, "-created_date"),
  ]);
  const preview = calculateTerminationPreview({ contract, product, financeItems, requestDate });
  const activeCycles = cycles.filter((item) => item.arquivado !== true);

  for (const cycle of activeCycles) {
    unwrapCommandResult(await archiveCycleCascade(cycle.id, `Contrato encerrado em ${requestDate}.`));
  }
  for (const project of projects.filter((item) => item.arquivado !== true)) {
    await archiveProjectGraph(project, requestDate);
  }

  const terminationOperationId = `encerramento-contrato:${contract.id}:${requestDate}`;
  const results = await Promise.allSettled(preview.futureAccounts.map((item) => atualizarRegistroFinanceiro(item.id, {
    status_pagamento: "cancelado",
    data_pagamento: "",
    cancelamento_origem: "encerramento_contrato",
    cancelamento_operacao_id: terminationOperationId,
    cancelamento_reversivel: true,
    status_antes_cancelamento: item.status_pagamento === "parcial" ? "parcial" : item.status_pagamento === "atrasado" ? "atrasado" : "pendente",
    cancelado_em: new Date().toISOString(),
    restaurado_em: "",
    observacoes: `${String(item.observacoes || "")}${item.observacoes ? "\n" : ""}Cancelada por encerramento solicitado em ${requestDate}.`,
  }).then(unwrapCommandResult)));
  const failed = results.filter((result) => result.status === "rejected");
  if (failed.length) throw new Error(`${failed.length} parcela(s) futura(s) não puderam ser canceladas. O contrato não foi encerrado.`);

  let penaltyRecord = financeItems.find((item) => String(item.registro_financeiro || "").startsWith(`RESCISAO | ${contract.id}`));
  if (preview.penalty > 0 && !penaltyRecord) {
    penaltyRecord = unwrapCommandResult(await criarRegistroFinanceiro({
      registro_financeiro: `RESCISAO | ${contract.id} | ${requestDate}`,
      tipo_movimento: "entrada",
      natureza: "conta_receber",
      origem_lancamento: "contrato",
      contrato_id: contract.id,
      cliente_id: contract.cliente_id || "",
      projeto_id: "",
      ciclo_mensal_id: "",
      categoria: "Multa rescisória",
      descricao: `Multa de ${preview.penaltyPercent}% sobre o saldo proporcional restante do contrato.`,
      data_vencimento: requestDate,
      dias_para_vencer: 0,
      observacoes: `Base proporcional restante: R$ ${preview.remainingBase.toFixed(2)}. Solicitação em ${requestDate}.`,
      plano: contract.nome_contrato || "",
      renovacao: false,
      dre_classificacao: "outra_receita",
      saude_financeira: "em_dia",
      status_pagamento: "pendente",
      total_previsto: Number(preview.penalty.toFixed(2)),
      valor_mensal: 0,
      verba_anuncio: 0,
      metodo_pagamento: contract.forma_pagamento || "outro",
    }));
  }

  unwrapCommandResult(await atualizarContrato(contract.id, {
    status_contrato: "encerrado",
    data_solicitacao_rescisao: requestDate,
    data_encerramento: requestDate,
    motivo_rescisao: String(reason || "").trim(),
    valor_base_rescisao: Number(preview.remainingBase.toFixed(2)),
    valor_multa_rescisao: Number(preview.penalty.toFixed(2)),
    rescisao_multa_percentual: preview.penaltyPercent,
    rescisao_aplicada: preview.penalty > 0,
  }));

  unwrapCommandResult(await arquivarContrato(contract.id, `Encerrado em ${requestDate}${reason ? ` · ${String(reason).trim()}` : ""}.`));

  return { ...preview, penaltyRecord, archivedCycles: activeCycles.length, archivedProjects: projects.filter((item) => item.arquivado !== true).length };
}
