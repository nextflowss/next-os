import {
  canAccessModule,
  canPerform,
  canReadResource,
  getEffectiveModules,
  NEXTOS_MODULES,
  resolveAccessProfile,
  ROLE_MAX_MODULES,
} from "../../base44/functions/_shared/nextos-access.ts";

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

function activeProfile(papel: "admin" | "producao" | "comercial" | "leitura", modules = ROLE_MAX_MODULES[papel]) {
  return { status: "ativo", papel, modulos_habilitados: [...modules] };
}

Deno.test("matriz ADMIN acessa todos os modulos, administra usuarios e executa operacoes destrutivas autorizadas", () => {
  const profile = activeProfile("admin");
  assertEquals(getEffectiveModules(profile), [...NEXTOS_MODULES]);
  assert(NEXTOS_MODULES.every((module) => canAccessModule(profile, module)));
  assert(canPerform(profile, "manage_users", "UsuarioAcesso"));
  assert(canPerform(profile, "delete", "Cliente"));
  assert(canPerform(profile, "purge", "Cliente"));
});

Deno.test("matriz PRODUCAO permite somente modulos operacionais e bloqueia areas comerciais, sensiveis e configuracoes", () => {
  const profile = activeProfile("producao");
  assertEquals(getEffectiveModules(profile), [
    "hoje", "visao_geral", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao",
  ]);
  for (const module of ["hoje", "visao_geral", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao"]) {
    assert(canAccessModule(profile, module), `PRODUCAO deveria acessar ${module}`);
  }
  for (const module of ["clientes", "financeiro", "contratos", "configuracoes", "usuarios"]) {
    assert(!canAccessModule(profile, module), `PRODUCAO nao deveria acessar ${module}`);
  }
  assert(!canReadResource(profile, "Financeiro"));
  assert(!canPerform(profile, "manage_users", "UsuarioAcesso"));
});

Deno.test("matriz COMERCIAL permite Clientes e Propostas IA, limita Cliente a criar/editar e bloqueia producao, financeiro e configuracoes", () => {
  const profile = activeProfile("comercial");
  assertEquals(getEffectiveModules(profile), ["clientes", "propostas_ia", "central_ia_comercial"]);
  assert(canAccessModule(profile, "clientes"));
  assert(canAccessModule(profile, "propostas_ia"));
  assert(canPerform(profile, "create", "Cliente"));
  assert(canPerform(profile, "update", "Cliente"));
  assert(!canPerform(profile, "delete", "Cliente"));
  assert(!canPerform(profile, "archive", "Cliente"));
  for (const module of ["hoje", "visao_geral", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao", "financeiro", "configuracoes"]) {
    assert(!canAccessModule(profile, module), `COMERCIAL nao deveria acessar ${module}`);
  }
});

Deno.test("matriz LEITURA le somente modulo habilitado e nega mutacoes e IA", () => {
  const profile = activeProfile("leitura", ["clientes"]);
  assert(canAccessModule(profile, "clientes"));
  assert(canReadResource(profile, "Cliente"));
  assert(!canAccessModule(profile, "tarefas"));
  assert(!canReadResource(profile, "Tarefa"));
  for (const action of ["create", "update", "archive", "restore", "delete", "purge", "approve", "publish"]) {
    assert(!canPerform(profile, action, "Cliente"), `LEITURA nao deveria executar ${action}`);
  }
  assert(!canPerform(profile, "use_ai", "CentralIA"));
  assert(!canPerform(profile, "use_ai", "PropostaIA"));
});

Deno.test("modulos efetivos sao sempre a intersecao entre limite do papel e modulos habilitados", () => {
  assertEquals(getEffectiveModules(activeProfile("producao", ["hoje", "financeiro", "usuarios"])), ["hoje"]);
  assertEquals(getEffectiveModules(activeProfile("comercial", ["clientes", "tarefas", "financeiro"])), ["clientes"]);
  assert(!canAccessModule(activeProfile("producao", ["financeiro"]), "financeiro"));
  assert(!canAccessModule(activeProfile("comercial", ["tarefas"]), "tarefas"));
});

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
