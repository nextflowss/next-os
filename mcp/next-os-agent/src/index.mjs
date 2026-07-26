import { SEVERITY_WEIGHT } from "./contracts.mjs";
import { normalizeCollections } from "./normalize.mjs";
import { evaluateRules } from "./rules.mjs";

function hash(value) { let current = 2166136261; for (const char of value) { current ^= char.charCodeAt(0); current = Math.imul(current, 16777619); } return (current >>> 0).toString(16).padStart(8, "0"); }
function key(item) { return `${item.tipo}|${item.evidencias.registros.map((record) => `${record.entidade}:${record.id}`).sort().join(",")}`; }
function order(a, b) { return SEVERITY_WEIGHT[b.severidade] - SEVERITY_WEIGHT[a.severidade] || a.tipo.localeCompare(b.tipo) || key(a).localeCompare(key(b)); }

/** @param {{ load(): Promise<Record<string, Array<Record<string, unknown>>>> }} provider @param {{ analysisDate: string }} options */
export async function analyzeOperationalData(provider, options) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(options?.analysisDate || "")) throw new Error("analysisDate deve estar no formato YYYY-MM-DD.");
  const analysisDate = options.analysisDate;
  const suggestions = evaluateRules(normalizeCollections(await provider.load()), analysisDate).map((item) => ({ ...item, id: `sug_${hash(`${analysisDate}|${key(item)}`)}`, data_analise: analysisDate })).sort(order);
  const priorityRecords = suggestions.slice(0, 3).flatMap((item) => item.evidencias.registros);
  if (priorityRecords.length) suggestions.push({ id: `sug_${hash(`${analysisDate}|prioridades|${priorityRecords.map((item) => `${item.entidade}:${item.id}`).join(",")}`)}`, tipo: "prioridades_operacionais_dia", severidade: "alta", titulo: "Prioridades operacionais do dia", explicacao: "Consolidação das três ocorrências de maior severidade para o dia.", evidencias: { registros: priorityRecords }, acao_sugerida: "Tratar as prioridades na ordem apresentada.", modulo: "Operação", data_analise: analysisDate });
  return { data_analise: analysisDate, sugestoes: suggestions.sort(order) };
}
