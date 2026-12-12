import { handleRequest } from "../../base44/functions/cycleShare/handler.ts";
import { hashPortalPin, issuePortalSession } from "../../base44/shared/client-portal-security.ts";
import { withAccessEntities } from "./access-fixtures.ts";

function equal(actual: unknown, expected: unknown, message = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Esperado ${JSON.stringify(expected)}, recebido ${JSON.stringify(actual)}`);
  }
}

Deno.test("portal soma pendencias antigas de todos os contratos, desconta baixas e nao expõe outros clientes", async () => {
  const empresaId = "empresa-teste";
  const clienteId = "client-portal";
  const token = "portal-link-valido";
  const secret = "portal-finance-tests-key";
  const currentMonth = new Date().toISOString().slice(0, 7);
  const futureMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
  Deno.env.set("NEXTOS_PORTAL_PIN_KEY", secret);
  const cycles = [
    { id: "cycle-current", empresa_id: empresaId, cliente_id: clienteId, contrato_id: "contract-new", mes_referencia: currentMonth, status_do_ciclo: "em_andamento", arquivado: false },
    { id: "cycle-old", empresa_id: empresaId, cliente_id: clienteId, contrato_id: "contract-old", mes_referencia: "2024-08", status_do_ciclo: "concluido", arquivado: false },
    { id: "cycle-future", empresa_id: empresaId, cliente_id: clienteId, contrato_id: "contract-new", mes_referencia: futureMonth, status_do_ciclo: "planejamento", arquivado: false },
  ];
  const share = { id: "share-1", empresa_id: empresaId, client_id: clienteId, cycle_id: "cycle-current", token, enabled: true };
  const pinUpdatedAt = "2026-10-01T12:00:00.000Z";
  const credential = {
    id:"credential-1", empresa_id:empresaId, cliente_id:clienteId,
    pin_hash: await hashPortalPin("2468", clienteId, secret),
    pin_updated_at: pinUpdatedAt,
  };
  const record = (id: string, amount: number, extra: Record<string, unknown> = {}) => ({
    id, empresa_id: empresaId, cliente_id: clienteId, contrato_id: "contract-old",
    natureza: "conta_receber", tipo_movimento: "entrada", status_pagamento: "pendente",
    total_previsto: amount, data_vencimento: "2024-09-05", ...extra,
  });
  const rows = [
    record("current-pending", 1000, { contrato_id: "contract-new", ciclo_mensal_id: "cycle-current", data_vencimento: `${currentMonth}-25` }),
    record("old-pending", 400, { ciclo_mensal_id: "cycle-old" }),
    record("old-partial", 250, { status_pagamento: "parcial", total_baixado: 100, saldo_aberto: 150 }),
    record("old-paid", 500, { status_pagamento: "pago", ciclo_mensal_id: "cycle-old" }),
    record("current-paid", 200, { contrato_id: "contract-new", ciclo_mensal_id: "cycle-current", status_pagamento: "pago", data_vencimento: `${currentMonth}-05` }),
    record("legacy-current", 75, { contrato_id: "contract-new", cliente_id: "", ciclo_mensal_id: "cycle-current" }),
    record("cancelled", 300, { status_pagamento: "cancelado" }),
    record("archived", 200, { arquivado: true }),
    record("another-client", 900, { cliente_id: "outro-cliente" }),
    record("another-tenant", 800, { empresa_id: "outra-empresa" }),
    record("cash-entry", 400, { natureza: "entrada_avulsa" }),
    record("payable", 600, { natureza: "conta_pagar", tipo_movimento: "saida" }),
    record("future-cycle", 1500, { contrato_id: "contract-new", ciclo_mensal_id: "cycle-future", data_vencimento: `${futureMonth}-05` }),
    record("future-no-cycle", 600, { contrato_id: "contract-new", ciclo_mensal_id: "", data_vencimento: `${futureMonth}-16` }),
    record("future-cycle-early-due", 250, { contrato_id: "contract-new", ciclo_mensal_id: "cycle-future", data_vencimento: `${currentMonth}-25` }),
    record("current-cycle-future-due", 150, { contrato_id: "contract-new", ciclo_mensal_id: "cycle-current", data_vencimento: `${futureMonth}-22` }),
  ];
  const financeQueries: Record<string, unknown>[] = [];
  const empty = { filter: async () => [], get: async () => null };
  const entities = withAccessEntities({
    CycleShare: { filter: async () => [share] },
    CicloMensal: {
      get: async (id: string) => cycles.find((cycle) => cycle.id === id) || null,
      filter: async () => cycles,
    },
    Cliente: { get: async (id: string) => ({ id, empresa_id: empresaId, nome: "Cliente" }) },
    Contrato: { get: async (id: string) => ({ id, empresa_id: empresaId, cliente_id: clienteId, nome_contrato: "Contrato", status_contrato: "ativo", tipo_valor: "mensal" }) },
    ClientPortalCredential: { filter: async () => [credential] },
    Financeiro: {
      filter: async (query: Record<string, unknown>) => {
        financeQueries.push(query);
        // O mock devolve registros extras para confirmar que a resposta pública os rejeita.
        return query.cliente_id ? rows : rows.filter((item) => item.contrato_id === query.contrato_id);
      },
    },
    Agenda: empty,
    RoteiroGeracao: empty,
    ContratoDocumento: empty,
  }, null, "admin");
  const createClient = () => ({ auth: { me: async () => null }, asServiceRole: { entities } });
  const session = await issuePortalSession({
    token, clientId: clienteId, cycleId: share.cycle_id, pinUpdatedAt, secret,
  });

  async function view(cycleId?: string) {
    const response = await handleRequest(new Request("https://nextos.test/api/functions/cycleShare", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation: "public_view", token, session, ...(cycleId ? { cycleId } : {}) }),
    }), createClient);
    const payload = await response.json();
    equal(response.status, 200, JSON.stringify(payload));
    return payload;
  }

  const current = await view();
  equal(current.finance.visibleThroughMonth, currentMonth);
  equal(current.finance.openTotal, 1625);
  equal(current.finance.openTotal, current.finance.overdueTotal + current.finance.upcomingTotal);
  equal(current.finance.paidTotal, 200);
  equal(current.finance.items.some((item: any) => item.id.startsWith("future-") || item.id === "current-cycle-future-due"), false);
  equal(current.finance.items.map((item: any) => item.id), [
    "old-pending", "old-partial", "legacy-current", "current-pending", "current-paid",
  ]);
  equal(current.finance.items.find((item: any) => item.id === "old-pending").competency, "2024-08");
  equal(current.finance.items.find((item: any) => item.id === "old-partial").openBalance, 150);
  equal(financeQueries.some((query) => query.cliente_id === clienteId && query.empresa_id === empresaId), true);

  const oldCycle = await view("cycle-old");
  equal(oldCycle.finance.openTotal, 1625);
  equal(oldCycle.finance.items.some((item: any) => item.id === "current-paid"), false);
  equal(oldCycle.finance.items.some((item: any) => item.id === "old-paid"), true);
  equal(oldCycle.finance.paidTotal, 500);

  // Mes futuro so e liberado quando seu ciclo assume "em andamento".
  cycles[0].status_do_ciclo = "concluido";
  const waitingFuture = await view();
  equal(waitingFuture.finance.visibleThroughMonth, currentMonth);
  equal(waitingFuture.finance.openTotal, 1625);

  cycles[2].status_do_ciclo = "em_andamento";
  const futureActive = await view();
  equal(futureActive.finance.visibleThroughMonth, futureMonth);
  equal(futureActive.finance.openTotal, 4125);
  equal(futureActive.finance.items.some((item: any) => item.id === "future-cycle"), true);
});
