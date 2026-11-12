export const RESPONSIBILITY_CATEGORY_LABELS = {
  gravacao: "Gravação",
  edicao: "Edição",
  trafego_pago: "Tráfego Pago",
  investidor: "Investidor",
  programacao: "Programação",
  estrategia_marketing: "Estratégia de Marketing",
};

export const TASK_TYPE_RESPONSIBILITY_CATEGORY = {
  briefing: "estrategia_marketing",
  planejamento: "estrategia_marketing",
  roteiro: "estrategia_marketing",
  gravacao: "gravacao",
  edicao: "edicao",
  trafego_pago: "trafego_pago",
  programacao: "programacao",
  estrategia_marketing: "estrategia_marketing",
};

export function recommendedCategoryForTaskType(type) {
  return TASK_TYPE_RESPONSIBILITY_CATEGORY[String(type || "")] || "";
}

export function isSelectableResponsible(profile, resource) {
  if (!profile || profile.status !== "ativo" || profile.arquivado === true || !profile.user_id) return false;
  return resource ? profile.eligibleResources?.includes(resource) : true;
}

export function responsibleIdentity(record, directory = [], fields = {}) {
  const idField = fields.idField ?? "responsavel_id";
  const snapshotField = fields.snapshotField ?? "responsavel_nome_snapshot";
  const legacyField = fields.legacyField ?? "responsavel";
  const id = String(record?.[idField] || "").trim();
  const profile = id ? directory.find((item) => item.id === id) : null;
  const snapshot = String(record?.[snapshotField] || "").trim();
  const legacy = String(record?.[legacyField] || "").trim();
  const name = String(profile?.nome || snapshot || legacy || id || "").trim();
  return {
    id,
    name: name || "Sem responsável",
    profile,
    unassigned: !id && !snapshot && !legacy,
    inactive: Boolean(id && profile && profile.status !== "ativo"),
    unresolved: Boolean(id && !profile),
    legacy: Boolean(!id && legacy),
  };
}

export function responsibleNamesForRecord(record, directory = []) {
  const ids = Array.isArray(record?.responsaveis_ids) && record.responsaveis_ids.length
    ? record.responsaveis_ids : [record?.responsavel_id].filter(Boolean);
  const uniqueIds = [...new Set(ids.map(String).filter(Boolean))];
  return uniqueIds.map((id, index) => {
    const profile = directory.find((item) => String(item.id) === id);
    if (profile?.nome) return profile.nome;
    // Fallback de legados: nunca expor chaves internas na interface.
    const snapshot = index === 0 ? String(record?.responsavel_nome_snapshot || "").trim() : "";
    return snapshot || "Responsável indisponível";
  });
}

export function clientResponsibleIdentity(record, directory = []) {
  return responsibleIdentity(record, directory, {
    idField: "responsavel_interno_id",
    snapshotField: "responsavel_interno_nome_snapshot",
    legacyField: "responsavel_interno",
  });
}

export function responsiblePayload(profile, fields = {}) {
  const idField = fields.idField || "responsavel_id";
  if (!profile?.id) return { [idField]: "" };
  return { [idField]: profile.id };
}
