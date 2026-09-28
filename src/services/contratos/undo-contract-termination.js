import { atualizarContrato, restaurarContrato } from "@/commands/contratos/contrato.commands";
import { restoreCycleCascade } from "@/commands/ciclos/ciclo.commands";
import { atualizarRegistroFinanceiro } from "@/commands/financeiro/financeiro.commands";
import { authorizedDataService } from "@/services/access/access.service";
import { unwrapCommandResult } from "@/services/core/command-result";

function daysUntil(date, referenceDate) {
  if (!date) return 0;
  const due = new Date(`${date}T12:00:00`);
  const ref = new Date(`${referenceDate}T12:00:00`);
  if (Number.isNaN(due.getTime()) || Number.isNaN(ref.getTime())) return 0;
  return Math.ceil((due.getTime() - ref.getTime()) / 86400000);
}

function reopenedState(record, referenceDate) {
  const days = daysUntil(record.data_vencimento, referenceDate);
  const total = Math.max(0, Number(record.total_previsto || 0));
  const settled = Math.min(total, Math.max(0, Number(record.total_baixado || 0)));
  const balance = Math.max(0, Number((total - settled).toFixed(2)));
  const status = balance <= 0.009 ? "pago" : settled > 0.009 ? "parcial" : days < 0 ? "atrasado" : "pendente";
  return {
    status_pagamento: status,
    total_baixado: settled,
    saldo_aberto: balance,
    saude_financeira: status === "pago" ? "em_dia" : days < -15 ? "inadimplente" : days < 0 ? "atrasado" : days <= 5 ? "atencao" : "em_dia",
    dias_para_vencer: status === "pago" ? 0 : days,
    data_pagamento: status === "pago" ? record.data_pagamento || "" : "",
  };
}

function terminationReason(requestDate) {
  return `Contrato encerrado em ${requestDate}.`;
}

function wasArchivedByTermination(record, requestDate) {
  return record?.arquivado === true && String(record?.motivo_arquivamento || "").startsWith(terminationReason(requestDate));
}

async function restoreProjectGraph(project, requestDate) {
  const [tasks, pieces, agenda] = await Promise.all([
    authorizedDataService.listRelatedRecords("Tarefa", "projeto_id", project.id, "ordem"),
    authorizedDataService.listRelatedRecords("PecaConteudo", "projeto_id", project.id, "ordem_da_peca"),
    authorizedDataService.listRelatedRecords("Agenda", "projeto_id", project.id, "data"),
  ]);

  if (wasArchivedByTermination(project, requestDate)) {
    await authorizedDataService.command("Projeto", "restore", { id: project.id });
  }
  await Promise.all([
    ...tasks.filter((item) => wasArchivedByTermination(item, requestDate)).map((item) => authorizedDataService.command("Tarefa", "restore", { id: item.id })),
    ...pieces.filter((item) => wasArchivedByTermination(item, requestDate)).map((item) => authorizedDataService.command("PecaConteudo", "restore", { id: item.id })),
    ...agenda.filter((item) => wasArchivedByTermination(item, requestDate)).map((item) => authorizedDataService.command("Agenda", "restore", { id: item.id })),
  ]);
}

export async function previewUndoContractTermination(contract) {
  const requestDate = String(contract?.data_solicitacao_rescisao || contract?.data_encerramento || "").slice(0, 10);
  if (!contract?.id || !requestDate) {
    throw new Error("O contrato não possui uma rescisão identificável para desfazer.");
  }

  const [financeItems, cycles, projects] = await Promise.all([
    authorizedDataService.listRelatedRecords("Financeiro", "contrato_id", contract.id, "data_vencimento"),
    authorizedDataService.listRelatedRecords("CicloMensal", "contrato_id", contract.id, "-created_date"),
    authorizedDataService.listRelatedRecords("Projeto", "contrato_id", contract.id, "-created_date"),
  ]);
  const operationId = `encerramento-contrato:${contract.id}:${requestDate}`;
  const accounts = financeItems.filter((item) => item.status_pagamento === "cancelado" && item.cancelamento_operacao_id === operationId);
  const penalty = financeItems.find((item) => String(item.registro_financeiro || "").startsWith(`RESCISAO | ${contract.id}`));

  return {
    requestDate,
    operationId,
    cycles: cycles.filter((item) => wasArchivedByTermination(item, requestDate)),
    projects: projects.filter((item) => wasArchivedByTermination(item, requestDate)),
    accounts,
    penalty,
  };
}

export async function undoContractTermination(contract) {
  if (!contract?.id || contract.status_contrato !== "encerrado") {
    throw new Error("Somente contratos encerrados podem ter o encerramento desfeito.");
  }
  const preview = await previewUndoContractTermination(contract);
  if (preview.penalty?.status_pagamento === "pago") {
    throw new Error("A multa rescisória já foi baixada. Estorne a multa antes de desfazer o encerramento.");
  }

  // O pai volta primeiro para que as restaurações dos ciclos passem pela validação hierárquica.
  if (contract.arquivado === true) unwrapCommandResult(await restaurarContrato(contract.id));
  unwrapCommandResult(await atualizarContrato(contract.id, {
    status_contrato: "ativo",
    data_solicitacao_rescisao: "",
    data_encerramento: "",
    motivo_rescisao: "",
    valor_base_rescisao: 0,
    valor_multa_rescisao: 0,
    rescisao_multa_percentual: 0,
    rescisao_aplicada: false,
  }));

  for (const cycle of preview.cycles) {
    unwrapCommandResult(await restoreCycleCascade(cycle.id));
  }
  for (const project of preview.projects) {
    await restoreProjectGraph(project, preview.requestDate);
  }

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  for (const account of preview.accounts) {
    const restored = reopenedState(account, today);
    unwrapCommandResult(await atualizarRegistroFinanceiro(account.id, {
      ...restored,
      cancelamento_reversivel: false,
      restaurado_em: now,
      observacoes: `${String(account.observacoes || "")}${account.observacoes ? "\n" : ""}[REABERTO_POR_DESFAZER_RESCISAO] Reaberto em ${today}.`,
    }));
  }

  if (preview.penalty && preview.penalty.status_pagamento !== "cancelado") {
    unwrapCommandResult(await atualizarRegistroFinanceiro(preview.penalty.id, {
      status_pagamento: "cancelado",
      data_pagamento: "",
      cancelamento_origem: "outro",
      cancelamento_operacao_id: `desfazer-encerramento:${contract.id}:${today}`,
      cancelamento_reversivel: false,
      status_antes_cancelamento: preview.penalty.status_pagamento === "parcial" ? "parcial" : preview.penalty.status_pagamento === "atrasado" ? "atrasado" : "pendente",
      cancelado_em: now,
      restaurado_em: "",
      observacoes: `${String(preview.penalty.observacoes || "")}${preview.penalty.observacoes ? "\n" : ""}Multa cancelada porque o encerramento do contrato foi desfeito em ${today}.`,
    }));
  }

  return {
    contractId: contract.id,
    cyclesRestored: preview.cycles.length,
    projectsRestored: preview.projects.length,
    accountsReopened: preview.accounts.length,
    penaltyCancelled: Boolean(preview.penalty && preview.penalty.status_pagamento !== "cancelado"),
  };
}
