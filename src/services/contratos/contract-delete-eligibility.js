import { authorizedDataService } from "@/services/access/access.service";
import { contractDocumentService } from "@/services/contratos/contract-document.service";

const LABELS = {
  financeiro: "Financeiro",
  ciclos: "Ciclos",
  projetos: "Projetos",
  documentos: "Documentos emitidos",
};

export function isDisposableTerminationPenalty(item, contractId) {
  const id = String(contractId || "").trim();
  if (!id || !item) return false;
  const registro = String(item.registro_financeiro || "").trim();
  const status = String(item.status_pagamento || "").trim();
  const totalBaixado = Number(item.total_baixado || 0);
  return registro.startsWith(`RESCISAO | ${id} |`)
    && item.contrato_id === id
    && item.origem_lancamento === "contrato"
    && item.natureza === "conta_receber"
    && item.categoria === "Multa rescisória"
    && ["pendente", "cancelado"].includes(status)
    && totalBaixado <= 0
    && !String(item.data_pagamento || "").trim()
    && !String(item.baixa_id || "").trim()
    && !String(item.comprovante_url || "").trim()
    && !String(item.financeiro_origem_id || "").trim()
    && !String(item.projeto_id || "").trim()
    && !String(item.ciclo_mensal_id || "").trim();
}

export async function getContractDeleteEligibility(contractId) {
  if (!contractId) return { eligible: false, blockers: [], counts: {}, reason: "Contrato não informado." };

  const [financeiro, ciclos, projetos, documentos] = await Promise.all([
    authorizedDataService.listRelatedRecords("Financeiro", "contrato_id", contractId, "-created_date"),
    authorizedDataService.listRelatedRecords("CicloMensal", "contrato_id", contractId, "-created_date"),
    authorizedDataService.listRelatedRecords("Projeto", "contrato_id", contractId, "-created_date"),
    contractDocumentService.listVersions(contractId),
  ]);

  const disposableTerminationPenalties = financeiro.filter((item) => isDisposableTerminationPenalty(item, contractId));
  const protectedFinance = financeiro.filter((item) => !isDisposableTerminationPenalty(item, contractId));

  const counts = {
    financeiro: protectedFinance.length,
    ciclos: ciclos.length,
    projetos: projetos.length,
    documentos: documentos.length,
  };
  const blockers = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => ({ key, label: LABELS[key], count }));

  return {
    eligible: blockers.length === 0,
    blockers,
    counts,
    cleanup: {
      terminationPenalties: disposableTerminationPenalties.length,
    },
    reason: blockers.length
      ? "Este contrato possui histórico operacional, financeiro ou documental e deve ser preservado."
      : disposableTerminationPenalties.length
        ? "Sem histórico real. A multa técnica gerada pelo encerramento será removida junto com o contrato."
        : "Contrato encerrado sem histórico relacionado. A exclusão permanente está disponível para Admin.",
  };
}
