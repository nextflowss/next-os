import { handleRequest } from "../../base44/functions/cycleShare/handler.ts";
import { encryptWhatsAppToken } from "../../base44/shared/whatsapp-uazapi.ts";
import { withAccessEntities } from "./access-fixtures.ts";

function equal(actual: unknown, expected: unknown, message = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function memoryEntity(rows: any[]) {
  return {
    rows,
    async filter(query: Record<string, unknown>) {
      return rows.filter((row) => Object.entries(query || {}).every(([key, value]) => row?.[key] === value));
    },
    async create(payload: any) {
      const row = { id: payload.id || `id-${rows.length + 1}`, ...payload };
      rows.push(row);
      return row;
    },
    async update(id: string, patch: any) {
      const row = rows.find((item) => item.id === id);
      if (!row) throw new Error("not found");
      Object.assign(row, patch);
      return row;
    },
    async get(id: string) {
      return rows.find((item) => item.id === id) || null;
    },
  };
}

Deno.test("Portal: cada clique explícito pode reenviar WhatsApp, mas retry da mesma requisição não duplica", async () => {
  const empresaId = "empresa-teste";
  const clientId = "client-1";
  const cycleId = "cycle-1";
  const tokenSecret = "portal-whatsapp-test-secret";
  const encrypted = await encryptWhatsAppToken("instance-token", tokenSecret);
  Deno.env.set("NEXTOS_WHATSAPP_TOKEN_KEY", tokenSecret);
  Deno.env.set("NEXTOS_PUBLIC_ORIGIN", "https://nextflowss.com");

  const deliveries: any[] = [];
  const sentMessages: any[] = [];
  const entities = withAccessEntities({
    Cliente: memoryEntity([{
      id: clientId,
      empresa_id: empresaId,
      tipo_pessoa: "pj",
      nome: "Contato de Teste",
      representante_legal_nome: "Maria Helena da Silva",
      nome_fantasia: "Top Fit Academia",
      telefone_whatsapp: "98999990000",
      email: "cliente@teste.com",
      cpf: "",
      cnpj: "",
    }]),
    Contrato: memoryEntity([{ id: "contract-1", empresa_id: empresaId, cliente_id: clientId, status_contrato: "ativo", tipo_valor: "mensal" }]),
    CicloMensal: memoryEntity([{
      id: cycleId,
      empresa_id: empresaId,
      cliente_id: clientId,
      contrato_id: "contract-1",
      mes_referencia: "2026-10",
      status_do_ciclo: "em_andamento",
    }]),
    CycleShare: memoryEntity([{
      id: "share-1",
      empresa_id: empresaId,
      client_id: clientId,
      cycle_id: cycleId,
      token: "portal-token",
      enabled: true,
      created_at: "2026-10-01T10:00:00.000Z",
    }]),
    ClientPortalCredential: memoryEntity([{
      id: "credential-1",
      empresa_id: empresaId,
      cliente_id: clientId,
      pin_hash: "already-configured",
      pin_updated_at: "2026-10-01T10:00:00.000Z",
      failed_attempts: 0,
      share_failed_attempts: 0,
    }]),
    WhatsAppConnection: memoryEntity([{
      id: "wa-1",
      empresa_id: empresaId,
      status: "connected",
      arquivado: false,
      primary: true,
      notificacoes_habilitadas: true,
      numero_conectado: "5598000000000",
      server_url: "https://uazapi.test",
      token_ciphertext: encrypted.ciphertext,
      token_iv: encrypted.iv,
    }]),
    WhatsAppNotificationDelivery: memoryEntity(deliveries),
  });

  const createClient = () => ({
    auth: { me: async () => ({ id: "admin-1", email: "admin@next.test", role: "admin" }) },
    asServiceRole: { entities },
    cleanup() {},
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.endsWith("/send/text")) throw new Error("unexpected url: " + url);
    sentMessages.push(JSON.parse(String(init?.body || "{}")));
    return Response.json({ messageid: "msg-" + sentMessages.length });
  }) as typeof fetch;

  const invoke = async (shareRequestId: string) => {
    const response = await handleRequest(new Request("https://nextos.test/api/functions/cycleShare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operation: "get_or_create",
        cycleId,
        sendWhatsApp: true,
        shareRequestId,
      }),
    }), createClient);
    return { status: response.status, body: await response.json() };
  };

  try {
    const first = await invoke("click-1");
    equal(first.status, 200);
    equal(first.body.automaticWhatsApp, true);
    equal(first.body.whatsappDeliveryStatus, "sent");
    equal(sentMessages.length, 1);
    equal(sentMessages[0].text.includes("Olá, Maria Helena da Silva!"), true);

    const technicalRetry = await invoke("click-1");
    equal(technicalRetry.status, 200);
    equal(technicalRetry.body.whatsappDeliveryStatus, "sent");
    equal(sentMessages.length, 1, "mesmo request id não pode reenviar");

    const secondClick = await invoke("click-2");
    equal(secondClick.status, 200);
    equal(secondClick.body.whatsappDeliveryStatus, "sent");
    equal(sentMessages.length, 2, "novo clique deve reenviar automaticamente");
    equal(deliveries.filter((row) => row.status === "sent").length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
