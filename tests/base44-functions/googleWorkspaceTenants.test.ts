import {
  activeGoogleConnection,
  createGoogleOauthState,
  encryptGoogleSecret,
  getCompanyGoogleAccess,
  GOOGLE_OAUTH_REDIRECT_URI,
  googleOAuthAuthorizationUrl,
  validateGoogleRedirectUri,
  verifyGoogleOauthState,
} from "../../base44/shared/google-workspace.ts";

function assert(value: unknown, label = "assertion failed"): asserts value {
  if (!value) throw new Error(label);
}
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)} but received ${JSON.stringify(actual)}`);
  }
}

Deno.test("Google: autoriza qualquer conta Google com callback único e state específico de cada empresa", async () => {
  const secret = "test-only-oauth-signing-key";
  const signedA = await createGoogleOauthState({
    empresaId: "empresa-a", userId: "admin-a", redirectUri: GOOGLE_OAUTH_REDIRECT_URI, iat: 123, nonce: "one",
  }, secret);
  const signedB = await createGoogleOauthState({
    empresaId: "empresa-b", userId: "admin-b", redirectUri: GOOGLE_OAUTH_REDIRECT_URI, iat: 456, nonce: "two",
  }, secret);
  const urlA = new URL(googleOAuthAuthorizationUrl("test-client-id", GOOGLE_OAUTH_REDIRECT_URI, signedA));
  const urlB = new URL(googleOAuthAuthorizationUrl("test-client-id", GOOGLE_OAUTH_REDIRECT_URI, signedB));
  assertEquals(urlA.searchParams.get("redirect_uri"), GOOGLE_OAUTH_REDIRECT_URI);
  assertEquals(urlB.searchParams.get("redirect_uri"), GOOGLE_OAUTH_REDIRECT_URI);
  assertEquals(urlA.searchParams.get("prompt"), "consent select_account");
  assertEquals(urlA.searchParams.get("access_type"), "offline");
  assert(!urlA.searchParams.has("login_hint"), "Nenhuma conta Google deve ficar fixa");
  assert(urlA.searchParams.get("state") !== urlB.searchParams.get("state"));
  assertEquals((await verifyGoogleOauthState(signedA, secret)).empresaId, "empresa-a");
  assertEquals((await verifyGoogleOauthState(signedB, secret)).empresaId, "empresa-b");
});

Deno.test("Google: acesso ao Drive respeita empresa_id sem herdar a conta da plataforma", async () => {
  const rows = [
    { id: "google-next", empresa_id: "next", status: "active", account_email: "next@example.test" },
    { id: "google-tenant", empresa_id: "cliente", status: "active", account_email: "cliente@example.test" },
  ];
  const queried: string[] = [];
  const entities = { GoogleConnection: {
    filter: async (query: { empresa_id: string; arquivado: boolean }) => {
      queried.push(query.empresa_id);
      return rows.filter((item) => item.empresa_id === query.empresa_id);
    },
  } };
  const first = await activeGoogleConnection(entities, "next");
  const other = await activeGoogleConnection(entities, "cliente");
  const noConnection = await activeGoogleConnection(entities, "nova-empresa");
  assertEquals(first?.account_email, "next@example.test");
  assertEquals(other?.account_email, "cliente@example.test");
  assertEquals(noConnection, null);
  assertEquals(queried, ["next", "cliente", "nova-empresa"]);
});

Deno.test("Google: empresa contratante usa sua propria conta para todos os clientes, mesmo quando filtro arquivado falha", async () => {
  const nextId = "workspace-next";
  const calls: Record<string, unknown>[] = [];
  const entities = { GoogleConnection: {
    filter: async (query: Record<string, unknown>) => {
      calls.push(query);
      // O backend de entidades pode falhar silenciosamente em filtros compostos.
      if (Object.hasOwn(query, "arquivado")) return [];
      return [
        { id: "google-next", empresa_id: nextId, status: "active", arquivado: false },
        { id: "google-archived", empresa_id: nextId, status: "revoked", arquivado: true },
      ];
    },
  } };
  const connection = await activeGoogleConnection(entities, nextId);
  assertEquals(connection?.id, "google-next");
  assertEquals(calls.length, 1);
  assertEquals(calls[0], { empresa_id: nextId });
});

Deno.test("Google: consulta de outra empresa nao herda o Google da Next", async () => {
  const entities = { GoogleConnection: {
    filter: async () => [
      { id: "google-next", empresa_id: "workspace-next", status: "active", arquivado: false },
    ],
  } };
  assertEquals(await activeGoogleConnection(entities, "workspace-assinante"), null);
});

Deno.test("Google: falha temporária de leitura não vira conta desconectada", async () => {
  let attempts = 0;
  const entities = { GoogleConnection: {
    filter: async (query: { empresa_id: string }) => {
      assertEquals(query.empresa_id, "next");
      attempts += 1;
      if (attempts === 1) throw new Error("Interrupção temporária no banco");
      return [{ id: "google-next", empresa_id: "next", status: "active", arquivado: false }];
    },
  } };
  const connection = await activeGoogleConnection(entities, "next");
  assertEquals(connection?.id, "google-next");
  assertEquals(attempts, 2);
});

Deno.test("Google: falha persistente de leitura mantém o diagnóstico de serviço, não OAuth", async () => {
  let attempts = 0;
  const entities = { GoogleConnection: {
    filter: async () => { attempts++; throw new Error("falha privada do banco"); },
  } };
  let error: { code?: string; status?: number; message?: string } | undefined;
  try { await activeGoogleConnection(entities, "next"); } catch (caught) { error = caught as typeof error; }
  assertEquals(attempts, 2);
  assertEquals(error?.code, "GOOGLE_CONNECTION_LOOKUP_FAILED");
  assertEquals(error?.status, 503);
  assert(!String(error?.message || "").includes("falha privada"));
});

Deno.test("Google: token renovado continua válido mesmo se persistência falhar temporariamente", async () => {
  const secret = "test-google-token-key";
  const oldAccess = await encryptGoogleSecret("access-antigo", secret);
  const refresh = await encryptGoogleSecret("refresh-valido", secret);
  const updates: Record<string, unknown>[] = [];
  const connection = {
    id: "google-next",
    empresa_id: "next",
    status: "active",
    arquivado: false,
    drive_enabled: true,
    access_token_ciphertext: oldAccess.ciphertext,
    access_token_iv: oldAccess.iv,
    refresh_token_ciphertext: refresh.ciphertext,
    refresh_token_iv: refresh.iv,
    token_expires_at: "2026-01-01T00:00:00.000Z",
  };
  const entities = { GoogleConnection: {
    filter: async () => [connection],
    update: async (_id: string, patch: Record<string, unknown>) => {
      updates.push(patch);
      throw new Error("falha transitória ao persistir token");
    },
  } };
  const fetchImpl = async () => new Response(JSON.stringify({
    access_token: "access-renovado",
    expires_in: 3600,
  }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
  const envGet = (name: string) => ({
    NEXT_GOOGLE_CLIENT_ID: "client-id",
    NEXT_GOOGLE_CLIENT_SECRET: "client-secret",
    NEXTOS_GOOGLE_TOKEN_KEY: secret,
  } as Record<string, string>)[name];

  const result = await getCompanyGoogleAccess({
    entities,
    empresaId: "next",
    envGet,
    fetchImpl,
    requireService: "drive",
  });

  assertEquals(result.accessToken, "access-renovado");
  assertEquals(updates.length, 1);
});

Deno.test("Google: somente callback HTTPS oficial do aplicativo é permitido", () => {
  assertEquals(validateGoogleRedirectUri(GOOGLE_OAUTH_REDIRECT_URI, () => undefined), GOOGLE_OAUTH_REDIRECT_URI);
  for (const invalid of [
    "https://outro-dominio.example/oauth/google/callback",
    "https://nextflowss.com/oauth/meta/callback",
    "http://nextflowss.com/oauth/google/callback",
    "https://nextflowss.com/oauth/google/callback?empresa=outra",
  ]) {
    let rejected = false;
    try { validateGoogleRedirectUri(invalid, () => undefined); }
    catch (error) { rejected = (error as { code?: string }).code === "GOOGLE_REDIRECT_INVALID"; }
    assert(rejected, `Deveria recusar ${invalid}`);
  }
});
