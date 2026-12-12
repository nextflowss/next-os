import { handleRequest } from "../../base44/functions/cycleShare/handler.ts";
import { hashPortalPin } from "../../base44/shared/client-portal-security.ts";

function equal(actual: unknown, expected: unknown, message = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
function assert(value: unknown, message = "Assert failed"): asserts value {
  if (!value) throw new Error(message);
}

const secret = "portal-global-test-key";
const empresaId = "empresa-1";
const clientId = "client-1";
const cycleId = "cycle-1";
const token = "a".repeat(64);
const pin = "2468";

async function setup(options: { withDuplicateCredential?: boolean } = {}) {
  Deno.env.set("NEXTOS_PORTAL_PIN_KEY", secret);
  const client: any = {
    id: clientId,
    empresa_id: empresaId,
    nome: "Claudio Lima",
    nome_fantasia: "Claudio Veiculos",
    email: "cliente@teste.com",
    cpf: "123.456.789-01",
    cnpj: "",
  };
  const cycle: any = {
    id: cycleId,
    empresa_id: empresaId,
    cliente_id: clientId,
    contrato_id: "contract-1",
    mes_referencia: "2026-10",
    prazo_do_mes: "2026-11-18",
    status_do_ciclo: "em_andamento",
    arquivado: false,
  };
  const share: any = {
    id: "share-1",
    empresa_id: empresaId,
    client_id: clientId,
    cycle_id: cycleId,
    token,
    enabled: true,
    created_at: "2026-10-20T10:00:00.000Z",
  };
  const company = { id: empresaId, nome_fantasia: "Next Cliente", status: "ativa", arquivado: false };
  const credential: any = {
    id: "credential-1",
    empresa_id: empresaId,
    cliente_id: clientId,
    pin_hash: await hashPortalPin(pin, clientId, secret),
    pin_updated_at: "2026-10-20T10:00:00.000Z",
    last_login_at: "2026-11-03T07:14:54.784Z",
    failed_attempts: 0,
    last_failed_at: "",
    locked_until: "",
    share_failed_attempts: 0,
    share_locked_until: "",
  };

  const credentialRows: any[] = [credential];
  if (options.withDuplicateCredential) {
    credentialRows.unshift({
      id: "credential-duplicate-newer",
      empresa_id: empresaId,
      cliente_id: clientId,
      pin_hash: await hashPortalPin("9999", clientId, secret),
      pin_updated_at: "2026-11-07T13:05:10.474Z",
      last_login_at: "",
      failed_attempts: 0,
      last_failed_at: "",
      locked_until: "",
      share_failed_attempts: 0,
      share_locked_until: "",
    });
  }

  const entities: any = {
    Cliente: {
      filter: async (query: Record<string, unknown>) => {
        if (query.email && String(query.email).toLowerCase() === client.email.toLowerCase()) return [client];
        if (query.cpf && String(query.cpf).replace(/\D/g, "") === client.cpf.replace(/\D/g, "")) return [client];
        return [];
      },
      get: async (id: string) => id === clientId ? client : null,
    },
    ClientPortalCredential: {
      filter: async (query: Record<string, unknown>) =>
        query.empresa_id === empresaId && query.cliente_id === clientId ? [...credentialRows] : [],
      update: async (id: string, patch: Record<string, unknown>) => {
        const row = credentialRows.find((item) => item.id === id);
        if (!row) throw new Error("credential mismatch");
        Object.assign(row, patch);
        return { ...row };
      },
      delete: async (id: string) => {
        const index = credentialRows.findIndex((item) => item.id === id);
        if (index >= 0) credentialRows.splice(index, 1);
        return { success: true };
      },
    },
    CycleShare: {
      filter: async (query: Record<string, unknown>) => {
        if (query.token === token && query.enabled === true) return [share];
        if (query.empresa_id === empresaId && query.client_id === clientId && query.enabled === true) return [share];
        return [];
      },
      update: async (_id: string, patch: Record<string, unknown>) => Object.assign(share, patch),
      create: async (data: Record<string, unknown>) => ({ id: "share-created", ...data }),
    },
    Contrato: { get: async (id: string) => ({ id, empresa_id: empresaId, cliente_id: clientId, status_contrato: "ativo", tipo_valor: "mensal" }) },
    CicloMensal: {
      get: async (id: string) => id === cycleId ? cycle : null,
      filter: async (query: Record<string, unknown>) =>
        query.empresa_id === empresaId && query.cliente_id === clientId ? [cycle] : [],
    },
    Empresa: {
      get: async (id: string) => id === empresaId ? company : null,
    },
  };

  const createClient = () => ({
    auth: { me: async () => null },
    asServiceRole: { entities },
    cleanup: () => undefined,
  });

  const invoke = async (body: Record<string, unknown>) => {
    const request = new Request("https://nextos.test/api/functions/cycleShare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const response = await handleRequest(request, createClient);
    return { status: response.status, body: await response.json(), cacheControl: response.headers.get("cache-control") };
  };

  return { credential, credentialRows, company, invoke };
}

Deno.test("Portal global autentica por e-mail + PIN e emite sessão persistente", async () => {
  const { credential, invoke } = await setup();
  const response = await invoke({ operation: "portal_login", identifier: "cliente@teste.com", pin });
  equal(response.status, 200);
  equal(response.body.ok, true);
  equal(response.body.token, token);
  equal(response.body.clientName, "Claudio Veiculos");
  equal(response.body.expiresIn, 604800);
  assert(typeof response.body.session === "string" && response.body.session.includes("."));
  assert(typeof response.body.handle === "string" && response.body.handle.includes("."));
  equal(credential.email_normalized, "cliente@teste.com");
  equal(credential.cpf_normalized, "12345678901");
  assert(Boolean(credential.last_login_at));
});

Deno.test("Portal global prioriza a credencial que já funcionou e remove duplicatas mais novas sem login", async () => {
  const { credentialRows, invoke } = await setup({ withDuplicateCredential: true });
  const response = await invoke({ operation: "portal_login", identifier: "cliente@teste.com", pin });
  equal(response.status, 200);
  equal(response.body.ok, true);
  equal(credentialRows.length, 1);
  equal(credentialRows[0].id, "credential-1");
});

Deno.test("Portal global retoma sessão sem pedir PIN enquanto ela estiver válida", async () => {
  const { invoke } = await setup();
  const login = await invoke({ operation: "portal_login", identifier: "cliente@teste.com", pin });
  const resumed = await invoke({ operation: "portal_resume", token: login.body.token, session: login.body.session });
  equal(resumed.status, 200);
  equal(resumed.body.ok, true);
  equal(resumed.body.clientName, "Claudio Veiculos");
});

Deno.test("Aparelho reconhecido consegue reentrar usando apenas o PIN", async () => {
  const { invoke } = await setup();
  const first = await invoke({ operation: "portal_login", identifier: "cliente@teste.com", pin });
  const second = await invoke({ operation: "portal_login", handle: first.body.handle, pin });
  equal(second.status, 200);
  equal(second.body.ok, true);
  equal(second.body.token, token);
  assert(Boolean(second.body.session));
});

Deno.test("sessão válida informa quando o deep link pertence a outro cliente", async () => {
  const { invoke } = await setup();
  const login = await invoke({ operation: "portal_login", identifier: "cliente@teste.com", pin });
  const resumed = await invoke({ operation: "portal_resume", token: login.body.token, session: login.body.session, cycleId: "cycle-outro-cliente" });
  equal(resumed.status, 200);
  equal(resumed.body.ok, true);
  equal(resumed.body.cycleAllowed, false);
});

Deno.test("login lembrado não abre silenciosamente ciclo de outro cliente", async () => {
  const { invoke } = await setup();
  const first = await invoke({ operation: "portal_login", identifier: "cliente@teste.com", pin });
  const response = await invoke({ operation: "portal_login", handle: first.body.handle, pin, cycleId: "cycle-outro-cliente" });
  equal(response.status, 409);
  equal(response.body.code, "PORTAL_CYCLE_ACCOUNT_MISMATCH");
});

Deno.test("Portal global não revela se identificador ou PIN estava incorreto", async () => {
  const { credential, invoke } = await setup();
  const response = await invoke({ operation: "portal_login", identifier: "cliente@teste.com", pin: "9999" });
  equal(response.status, 401);
  equal(response.body.code, "PORTAL_LOGIN_INVALID");
  equal(response.body.error, "Dados de acesso inválidos.");
  equal(credential.failed_attempts, 1);
});

Deno.test("Portal bloqueia empresa suspensa e proíbe cache mesmo com sessão anterior", async () => {
  const { company, invoke } = await setup();
  const login = await invoke({operation:"portal_login",identifier:"cliente@teste.com",pin});
  equal(login.status,200);equal(login.cacheControl,"no-store, private");
  company.status="suspensa";
  const resume=await invoke({operation:"portal_resume",token:login.body.token,session:login.body.session});
  equal(resume.status,401);equal(resume.cacheControl,"no-store, private");
  const again=await invoke({operation:"portal_login",handle:login.body.handle,pin});
  equal(again.status,401);
});
Deno.test("Portal rejeita credencial retornada fora da empresa sem alterar o registro",async()=>{
  const { credential, credentialRows, invoke }=await setup();
  credential.empresa_id="foreign-tenant";
  const denied=await invoke({operation:"portal_login",identifier:"cliente@teste.com",pin});
  equal(denied.status,500);equal(credentialRows.length,1);equal(credential.failed_attempts,0);
});
