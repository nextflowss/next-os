// Leituras operacionais compartilham o React Query entre paginas.
// A leitura so volta ao backend quando ausente, expirada, explicitamente
// invalidada apos escrita ou solicitada pelo usuario.
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { authorizedDataService } from "./access.service";
import { normalizePecaStatusRecord } from "@/features/os/pecas/peca.schema";

export const OPERATIONAL_STALE_MS = 10 * 60_000;
const definitions = {
  Tarefa: { key: nextOsKeys.tarefas(), sort: "ordem" },
  CicloMensal: { key: nextOsKeys.ciclos(), sort: "-created_date" },
  Cliente: { key: nextOsKeys.clientes(), sort: "-created_date" },
  Projeto: { key: nextOsKeys.projetos(), sort: "-created_date" },
  PecaConteudo: { key: nextOsKeys.pecas(), sort: "ordem_da_peca" },
  Agenda: { key: nextOsKeys.agenda(), sort: "data" },
  RoteiroGeracao: { key: nextOsKeys.roteiroGeracoes(), sort: "-gerado_em" },
  Contrato: { key: nextOsKeys.contratos(), sort: "-created_date" },
  Catalogo: { key: nextOsKeys.catalogo(), sort: "-created_date" },
  ConversaIA: { key: nextOsKeys.conversas("todas"), sort: "-data_ultima_interacao" },
};
const cycleScopedResources = new Set(["Tarefa", "PecaConteudo", "Agenda", "RoteiroGeracao"]);

export const operationalKey = (resource, { includeArchived = false, cycleId = "" } = {}) =>
  cycleId && cycleScopedResources.has(resource)
    ? [...nextOsKeys.all, "cycle-scope", String(cycleId), resource]
    : resource === "CicloMensal" && includeArchived
      ? nextOsKeys.ciclosAll() : definitions[resource]?.key || null;

export function readOperationalResource(client, resource, { force = false, includeArchived = false, cycleId = "", isolated = false } = {}) {
  const config = definitions[resource];
  if (!config) throw new Error("Recurso operacional desconhecido.");
  return client.fetchQuery({
    queryKey: operationalKey(resource, { includeArchived, cycleId }),
    queryFn: async () => {
      // Escopos de ciclo nunca substituem o cache global utilizado pelos
      // outros modulos, nem persistem snapshots parciais como historico total.
      const records = cycleId && cycleScopedResources.has(resource)
        ? await authorizedDataService.listResourceForCycle(resource, cycleId, config.sort)
        : await authorizedDataService.listResource(resource, config.sort, isolated ? { isolated: true } : undefined);
      if (!Array.isArray(records)) throw new Error("A leitura nao retornou dados confirmados.");
      const rows = records.filter((record) => (includeArchived || record?.arquivado !== true)
        && (resource !== "Agenda" || record.status !== "cancelado"));
      return resource === "PecaConteudo" ? rows.map(normalizePecaStatusRecord) : rows;
    },
    staleTime: force ? 0 : OPERATIONAL_STALE_MS,
    gcTime: 30 * 60_000,
    retry: false, // Gateway e o unico controlador de retentativas de 429.
  });
}
