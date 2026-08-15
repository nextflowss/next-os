import { authorizedDataService } from "@/services/access/access.service";
import { contractDocumentService } from "@/services/contratos/contract-document.service";

const LABELS = {
  financeiro: "Financeiro",
  ciclos: "Ciclos",
  projetos: "Projetos",
  documentos: "Documentos emitidos",
};

export async function getContractDeleteEligibility(contractId) {
  if (!contractId) return { eligible: false, blockers: [], counts: {}, reason: "Contrato não informado." };

  const [financeiro, ciclos, projetos, documentos] = await Promise.all([
    authorizedDataService.listRelatedRecords("Financeiro", "contrato_id", contractId, "-created_date"),
    authorizedDataService.listRelatedRecords("CicloMensal", "contrato_id", contractId, "-created_date"),
    authorizedDataService.listRelatedRecords("Projeto", "contrato_id", contractId, "-created_date"),
    contractDocumentService.listVersions(contractId),
  ]);

  const counts = {
    financeiro: financeiro.length,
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
    reason: blockers.length
      ? "Este contrato possui histórico operacional, financeiro ou documental e deve ser preservado."
      : "Contrato encerrado sem histórico relacionado. A exclusão permanente está disponível para Admin.",
  };
}
