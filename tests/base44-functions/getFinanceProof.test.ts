import { handleRequest } from "../../base44/functions/getFinanceProof/handler.ts";
import { withAccessEntities } from "./access-fixtures.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown, message?: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

const user = { id: "user-1", email: "admin@next.test", role: "admin" };

function request(financeId: string) {
  return new Request("https://next.test/getFinanceProof", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ financeId }),
  });
}

function clientFor(record: any) {
  const entities = withAccessEntities({
    Financeiro: {
      get: async (id: string) => id === record.id ? record : null,
      filter: async () => [],
    },
  }, user, "admin", { empresa_id: "empresa-teste" });
  return {
    auth: { me: async () => user },
    asServiceRole: { entities },
    integrations: {
      Core: {
        CreateFileSignedUrl: async ({ file_uri, expires_in }: any) => {
          assertEquals(file_uri, "private/empresa-teste/comprovante.pdf");
          assertEquals(expires_in, 300);
          return { signed_url: "https://signed.test/proof" };
        },
      },
    },
    cleanup: () => undefined,
  } as any;
}

Deno.test("gera link temporario para comprovante privado do mesmo tenant", async () => {
  const record = {
    id: "fin-1",
    empresa_id: "empresa-teste",
    comprovante_url: "base44-private:private/empresa-teste/comprovante.pdf",
    arquivado: false,
  };
  const response = await handleRequest(request(record.id), { createClient: () => clientFor(record) });
  const body = await response.json();
  assertEquals(response.status, 200);
  assertEquals(body.url, "https://signed.test/proof");
  assertEquals(body.temporary, true);
  assertEquals(body.expiresIn, 300);
});

Deno.test("nao entrega comprovante financeiro de outro tenant", async () => {
  const record = {
    id: "fin-other",
    empresa_id: "empresa-outra",
    comprovante_url: "base44-private:private/empresa-outra/segredo.pdf",
    arquivado: false,
  };
  const response = await handleRequest(request(record.id), { createClient: () => clientFor(record) });
  const body = await response.json();
  assertEquals(response.status, 404);
  assertEquals(body.code, "FINANCE_NOT_FOUND");
  assert(!JSON.stringify(body).includes("segredo.pdf"));
});

Deno.test("mantem compatibilidade com comprovante legado por URL", async () => {
  const record = {
    id: "fin-legacy",
    empresa_id: "empresa-teste",
    comprovante_url: "https://files.test/legacy.pdf",
    arquivado: false,
  };
  const response = await handleRequest(request(record.id), { createClient: () => clientFor(record) });
  const body = await response.json();
  assertEquals(response.status, 200);
  assertEquals(body.url, "https://files.test/legacy.pdf");
  assertEquals(body.temporary, false);
});
