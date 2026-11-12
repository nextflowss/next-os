import { canAccessModule, canPerform } from "./nextos-access.ts";

export const TASK_TYPE_RESPONSIBILITY_CATEGORY: Record<string, string> = {
  briefing: "estrategia_marketing",
  planejamento: "estrategia_marketing",
  roteiro: "estrategia_marketing",
  gravacao: "gravacao",
  edicao: "edicao",
  trafego_pago: "trafego_pago",
  programacao: "programacao",
  estrategia_marketing: "estrategia_marketing",
};

export const RESPONSIBLE_CONFIG: Record<string, {
  idField: string;
  snapshotField: string;
  legacyField?: string;
}> = {
  Tarefa: { idField: "responsavel_id", snapshotField: "responsavel_nome_snapshot", legacyField: "responsavel" },
  PecaConteudo: { idField: "responsavel_id", snapshotField: "responsavel_nome_snapshot", legacyField: "responsavel" },
  Projeto: { idField: "responsavel_id", snapshotField: "responsavel_nome_snapshot" },
  CicloMensal: { idField: "responsavel_id", snapshotField: "responsavel_nome_snapshot" },
  Cliente: { idField: "responsavel_interno_id", snapshotField: "responsavel_interno_nome_snapshot", legacyField: "responsavel_interno" },
  Contrato: { idField: "responsavel_id", snapshotField: "responsavel_nome_snapshot" },
  Financeiro: { idField: "responsavel_id", snapshotField: "responsavel_nome_snapshot" },
};

export function publicResponsibleProfile(profile: any) {
  return {
    id: String(profile?.id || ""),
    user_id: String(profile?.user_id || ""),
    nome: String(profile?.nome || ""),
    status: String(profile?.status || ""),
    papel: String(profile?.papel || ""),
    categorias_responsabilidade: Array.isArray(profile?.categorias_responsabilidade)
      ? profile.categorias_responsabilidade.map(String)
      : [],
    arquivado: profile?.arquivado === true,
    eligibleResources: ["Tarefa", "PecaConteudo", "Projeto", "CicloMensal", "Cliente", "Contrato", "Financeiro"]
      .filter((resource) => resource === "Contrato"
        ? canAccessModule(profile, "contratos")
        : resource === "Financeiro"
          ? canAccessModule(profile, "financeiro")
          : canPerform(profile, "update", resource)),
  };
}

export function responsibilityCategoryForTask(type: unknown) {
  return TASK_TYPE_RESPONSIBILITY_CATEGORY[String(type || "")] || "";
}
