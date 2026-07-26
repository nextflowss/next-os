import assert from "node:assert/strict";
import { FixtureDataClient } from "../../next-os-mcp/src/data/data-client.mjs";
import { fixtureData } from "../../next-os-mcp/src/data/fixture-data.mjs";
import { analyzeOperationalData } from "../src/index.mjs";
import { ReadOnlyOperationalDataProvider } from "../src/provider.mjs";

const copy = structuredClone(fixtureData);
copy.Tarefa[0].responsavel_id = "usr_001";
copy.Tarefa.push({ id: "tar_003", titulo: "Sem dono", cliente_id: "cli_001", concluida: false, status: "pendente", arquivado: false });
copy.Cliente.push({ id: "cli_003", status: "ativo", arquivado: false });
copy.Cliente.push({ id: "cli_004", status: "ativo", arquivado: true });
copy.Contrato.push({ id: "con_003", cliente_id: "cli_004", status_contrato: "ativo", arquivado: false });
copy.PecaConteudo.push({ id: "pec_002", cliente_id: "cli_001", status_da_peca: "parada", publicado: false, arquivado: false });
copy.PecaConteudo.push({ id: "pec_003", cliente_id: "cli_001", status_da_peca: "em_producao", publicado: false, arquivado: false });
copy.EventoSistema.push({ id: "evt_002", entidade: "Tarefa", registro_id: "tar_001", status_processamento: "falha", data_evento: "2026-07-26T10:00:00.000Z", arquivado: false });
const provider = new ReadOnlyOperationalDataProvider(new FixtureDataClient(copy));
const first = await analyzeOperationalData(provider, { analysisDate: "2026-07-26" });
const second = await analyzeOperationalData(provider, { analysisDate: "2026-07-26" });

assert.deepEqual(first, second, "a mesma fixture e data devem produzir resultado determinístico");
const types = new Set(first.sugestoes.map((item) => item.tipo));
for (const type of ["tarefa_atrasada", "tarefa_sem_responsavel", "peca_pendente", "peca_parada", "contrato_sem_ciclo_mensal", "ciclo_producao_atrasada", "cobranca_vencida", "cliente_sem_contrato_ativo", "vinculo_arquivado_ativo", "falha_auditoria_recente", "prioridades_operacionais_dia"]) assert(types.has(type), `regra ausente: ${type}`);
for (const suggestion of first.sugestoes) {
  assert.match(suggestion.id, /^sug_[0-9a-f]{8}$/);
  assert.equal(suggestion.data_analise, "2026-07-26");
  assert.ok(suggestion.evidencias.registros.length > 0);
}
assert.equal(copy.Tarefa.length, 3, "a análise não modifica a fixture");
process.stdout.write(`Testes aprovados: ${first.sugestoes.length} sugestões determinísticas.\n`);
