import { resolveAccessProfile } from "../../base44/shared/nextos-access.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
const admin = { id: "auth-user", email: "admin@next.test", role: "admin" };
const active = {
  id: "access-next", empresa_id: "tenant-next", user_id: "auth-user",
  email_normalizado: "admin@next.test", status: "ativo", papel: "admin",
  arquivado: false, modulos_habilitados: ["roteiros_ia"],
};
const company = { id: "tenant-next", status: "ativa", plano: "business", nome: "Next", arquivado: false };

function setup(input: { userReadFailures?: number; emailReadFailures?: number; companyReadFailures?: number } = {}) {
  let userReads = 0, emailReads = 0, companyReads = 0, creates = 0;
  const entities = {
    UsuarioAcesso: {
      filter: async (query: Record<string, unknown>) => {
        if ("user_id" in query) {
          userReads++;
          if (userReads <= (input.userReadFailures || 0)) throw Object.assign(new Error("Internal database error"), { status: 503 });
        }
        if ("email_normalizado" in query) {
          emailReads++;
          if (emailReads <= (input.emailReadFailures || 0)) throw Object.assign(new Error("Internal database error"), { status: 503 });
        }
        return [active];
      },
      create: async () => { creates++; throw new Error("Bootstrap is forbidden when backend is unhealthy"); },
      update: async () => active,
    },
    Empresa: {
      get: async () => {
        companyReads++;
        if (companyReads <= (input.companyReadFailures || 0)) throw Object.assign(new Error("Internal database error"), { status: 503 });
        return company;
      },
      filter: async () => [company],
    },
  };
  return { entities, get reads() { return { userReads, emailReads, companyReads, creates }; } };
}

Deno.test("Next OS acesso: 503 na leitura do perfil recupera sem bootstrap, sem perder autorizacao", async () => {
  const store = setup({ userReadFailures: 1 });
  const result = await resolveAccessProfile(admin, store.entities, { touchLastAccess: false });
  assert(result.allowed === true && result.profile?.empresa_id === "tenant-next");
  assert(store.reads.userReads >= 2 && store.reads.creates === 0);
});

Deno.test("Next OS acesso: erro persistente nao finge usuario ausente, nem cria cadastro duplicado", async () => {
  const store = setup({ userReadFailures: 20 });
  let caught: unknown;
  try { await resolveAccessProfile(admin, store.entities, { touchLastAccess: false }); } catch (error) { caught = error; }
  assert(caught instanceof Error);
  assert(store.reads.creates === 0);
});

Deno.test("Next OS acesso: erro 503 da Empresa nao vira empresa inativa", async () => {
  const store = setup({ companyReadFailures: 1 });
  const result = await resolveAccessProfile(admin, store.entities, { touchLastAccess: false });
  assert(result.allowed === true && store.reads.companyReads >= 2);
});

Deno.test("Next OS acesso: indisponibilidade persistente da Empresa falha fechada sem afirmar inatividade", async () => {
  const store = setup({ companyReadFailures: 20 });
  let caught: unknown;
  try { await resolveAccessProfile(admin, store.entities, { touchLastAccess: false }); } catch (error) { caught = error; }
  assert(caught instanceof Error);
  assert(store.reads.creates === 0);
});
