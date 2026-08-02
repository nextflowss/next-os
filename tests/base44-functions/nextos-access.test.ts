import { resolveAccessProfile } from "../../base44/functions/_shared/nextos-access.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}

function entities(seed: any[] = [], options: { filterError?: boolean; createMode?: "normal" | "recover" } = {}) {
  const rows = seed.map((row) => ({ ...row }));
  let creates = 0;
  return {
    rows,
    get creates() { return creates; },
    UsuarioAcesso: {
      filter: async (query: Record<string, unknown>) => {
        if (options.filterError) throw new Error("database-private-detail");
        return rows.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value));
      },
      create: async (data: Record<string, unknown>) => {
        creates += 1;
        const created = { id: `access-${creates}`, ...data };
        rows.push(created);
        if (options.createMode === "recover") throw new Error("unique constraint private detail");
        return created;
      },
      update: async (id: string, patch: Record<string, unknown>) => {
        const row = rows.find((item) => item.id === id);
        Object.assign(row, patch);
        return row;
      },
    },
  };
}

const user = { id: "admin-1", email: "Admin@Next.Test", full_name: "Admin", role: "admin" };

Deno.test("bootstrap cria um unico perfil e vincula identidade nativa", async () => {
  const store = entities();
  const result = await resolveAccessProfile(user, store, { now: () => new Date("2027-01-01T00:00:00Z") });
  assertEquals(result.allowed, true);
  assertEquals(store.creates, 1);
  assertEquals(store.rows[0].email_normalizado, "admin@next.test");
  assertEquals(store.rows[0].user_id, "admin-1");
});

Deno.test("bootstrap recupera corrida por unicidade sem criar segundo perfil", async () => {
  const store = entities([], { createMode: "recover" });
  const result = await resolveAccessProfile(user, store);
  assertEquals(result.allowed, true);
  assertEquals(store.rows.length, 1);
});

Deno.test("duplicidade falha fechada", async () => {
  const base = { user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo", papel: "admin", modulos_habilitados: ["usuarios"], arquivado: false };
  const result = await resolveAccessProfile(user, entities([{ id: "a", ...base }, { id: "b", ...base }]));
  assertEquals(result.reason, "duplicate_profile");
  assertEquals(result.allowed, false);
});

Deno.test("divergencia entre e-mail e user_id falha fechada", async () => {
  const result = await resolveAccessProfile(user, entities([{
    id: "a", user_id: "admin-1", email_normalizado: "outra@next.test", status: "ativo",
    papel: "admin", modulos_habilitados: ["usuarios"], arquivado: false,
  }]));
  assertEquals(result.reason, "identity_mismatch");
});

Deno.test("suspensao e revogacao nunca concedem acesso", async () => {
  for (const status of ["suspenso", "revogado"]) {
    const result = await resolveAccessProfile(user, entities([{
      id: status, user_id: "admin-1", email_normalizado: "admin@next.test", status,
      papel: "admin", modulos_habilitados: ["usuarios"], arquivado: false,
    }]));
    assertEquals(result.allowed, false);
    assertEquals(result.reason, status);
  }
});

Deno.test("erro de leitura de acesso e propagado sem bootstrap permissivo", async () => {
  const store = entities([], { filterError: true });
  let failed = false;
  try { await resolveAccessProfile(user, store); } catch { failed = true; }
  assert(failed);
  assertEquals(store.creates, 0);
});
