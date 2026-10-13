import { queryClientInstance } from "@/lib/query-client";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";

const roots = {
  Cliente: "clientes", Contrato: "contratos", Catalogo: "catalogo",
  Trabalho: "trabalhos", Projeto: "projetos", CicloMensal: "ciclos",
  Tarefa: "tarefas", Agenda: "agenda", PecaConteudo: "pecas",
  Financeiro: "financeiro", ConversaIA: "conversas",
};
const related = {
  Tarefa: ["ciclos", "pecas", "agenda"],
  Agenda: ["tarefas", "ciclos"],
  PecaConteudo: ["tarefas", "ciclos"],
  CicloMensal: ["tarefas", "pecas", "conversas"],
  RoteiroGeracao: ["tarefas", "ciclos", "conversas"],
};

// Only apply a server-confirmed record. Do not append to filtered lists:
// mutation hooks may already own an optimistic placeholder for that record.
export function mergeConfirmedRecord(previous, record, includeArchived = false) {
  if (!record?.id) return previous;
  if (Array.isArray(previous)) {
    if (record.deleted || (record.arquivado === true && !includeArchived)) {
      return previous.filter((item) => item?.id !== record.id);
    }
    return previous.map((item) => item?.id === record.id ? { ...item, ...record } : item);
  }
  if (previous && typeof previous === "object" && previous.id === record.id) {
    return { ...previous, ...record };
  }
  return previous;
}

export async function reconcileOperationalCache(resource, record, client = queryClientInstance) {
  const root = roots[resource];
  if (root) {
    const queryKey = [...nextOsKeys.all, root];
    // Ignore reads started before this commit instead of letting them restore
    // old status/owner data after the write response arrives.
    await client.cancelQueries({ queryKey });
    for (const [key, previous] of client.getQueriesData({ queryKey })) {
      client.setQueryData(key, mergeConfirmedRecord(previous, record, key.includes("todos")));
    }
    await client.invalidateQueries({ queryKey, refetchType: "none" });
  }
  if (resource === "ConversaIA") {
    await client.invalidateQueries({ queryKey: [...nextOsKeys.all, "conversa"], refetchType: "none" });
  }
  await Promise.all((related[resource] || []).map((name) => client.invalidateQueries({
    queryKey: [...nextOsKeys.all, name], refetchType: "none",
  })));
}

export async function invalidateProductionCaches(client = queryClientInstance) {
  await Promise.all(["tarefas", "pecas", "ciclos", "agenda"].map((name) => client.invalidateQueries({
    queryKey: [...nextOsKeys.all, name], refetchType: "active",
  })));
}

// Keys are shared by screens but must never survive a change of identity,
// company, role or module permissions. A refresh of the same scope stays warm.
let accessFingerprint = "";
export function resetOperationalCacheForAccess(profile, client = queryClientInstance) {
  const fingerprint = profile ? JSON.stringify([
    profile.id || profile.user_id || profile.email_normalizado || "",
    profile.empresa_id || "", profile.status || "", profile.papel || "",
    [...(profile.effectiveModules || profile.modulos_habilitados || [])].sort(),
    Object.entries(profile.permissions || {}).sort(([a], [b]) => a.localeCompare(b))
      .map(([resource, actions]) => [resource, [...(Array.isArray(actions) ? actions : [])].sort()]),
  ]) : "";
  if (fingerprint === accessFingerprint) return;
  accessFingerprint = fingerprint;
  void client.cancelQueries({ queryKey: nextOsKeys.all });
  client.removeQueries({ queryKey: nextOsKeys.all });
}
