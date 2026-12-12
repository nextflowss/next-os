import {
  canAccessModule,
  canPerform,
  canReadResource,
  getEffectiveModules,
  NEXTOS_MODULES,
  planHasCapability,
  resolveAccessProfile,
  ROLE_MAX_MODULES,
} from "../../base44/shared/nextos-access.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}

Deno.test("capacidades comerciais respeitam a matriz Start Business Pro Pro Max", () => {
  assertEquals(planHasCapability("start", "whatsapp"), false);
  assertEquals(planHasCapability("start", "social"), false);
  assertEquals(planHasCapability("business", "whatsapp"), true);
  assertEquals(planHasCapability("business", "social"), true);
  assertEquals(planHasCapability("business", "whatsapp_agent"), false);
  assertEquals(planHasCapability("business", "mcp"), false);
  assertEquals(planHasCapability("pro", "whatsapp_agent"), true);
  assertEquals(planHasCapability("pro", "mcp"), true);
  assertEquals(planHasCapability("pro_max", "mcp"), true);
});

function entities(seed: any[] = [], options: {
  listError?: boolean;
  createMode?: "normal" | "recover";
  updateError?: boolean;
  list429Failures?: number;
  company?: Record<string, unknown>;
} = {}) {
  const rows = seed.map((row) => ({ empresa_id: "empresa-teste", ...row }));
  let creates = 0;
  let listAttempts = 0;
  let remaining429Failures = options.list429Failures || 0;
  return {
    rows,
    get creates() { return creates; },
    get listAttempts() { return listAttempts; },
    Empresa: {
      get: async (id: string) => id === "empresa-teste" ? {
        id,
        nome: "Empresa Teste",
        status: "ativa",
        plano: "business",
        arquivado: false,
        ...(options.company || {}),
      } : null,
      filter: async (query: Record<string, unknown>) => query.is_plataforma === true
        ? [{ id: "empresa-teste", nome: "Empresa Teste", status: "ativa", plano: "interno", is_plataforma: true, arquivado: false }]
        : [],
    },
    UsuarioAcesso: {
      filter: async (query: Record<string, unknown>) => {
        listAttempts += 1;
        if (remaining429Failures > 0) {
          remaining429Failures -= 1;
          throw Object.assign(new Error("rate limit private detail"), { status: 429 });
        }
        if (options.listError) throw new Error("database-private-detail");
        return rows.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value));
      },
      list: async () => rows,
      create: async (data: Record<string, unknown>) => {
        creates += 1;
        const created = { id: `access-${creates}`, empresa_id: "empresa-teste", ...data };
        rows.push(created);
        if (options.createMode === "recover") throw new Error("unique constraint private detail");
        return created;
      },
      update: async (id: string, patch: Record<string, unknown>) => {
        if (options.updateError) throw new Error("update conflict private detail");
        const row = rows.find((item) => item.id === id);
        Object.assign(row, patch);
        return row;
      },
    },
  };
}

const user = { id: "admin-1", email: "Admin@Next.Test", full_name: "Admin", role: "admin" };

function activeProfile(papel: "admin" | "producao" | "comercial" | "financeiro", modules = ROLE_MAX_MODULES[papel]) {
  return { status: "ativo", papel, modulos_habilitados: [...modules] };
}

Deno.test("matriz ADMIN de tenant acessa modulos comerciais sem receber Trabalhos da plataforma", () => {
  const profile = activeProfile("admin");
  const expected = NEXTOS_MODULES.filter((module) => module !== "trabalhos");
  assertEquals(getEffectiveModules(profile), expected);
  assert(expected.every((module) => canAccessModule(profile, module)));
  assert(!canAccessModule(profile, "trabalhos"));
  assert(canPerform(profile, "manage_users", "UsuarioAcesso"));
  assert(canPerform(profile, "delete", "Cliente"));
  assert(canPerform(profile, "purge", "Cliente"));

  const platformProfile = { ...profile, empresa_is_plataforma: true };
  assertEquals(getEffectiveModules(platformProfile), [...NEXTOS_MODULES]);
  assert(canAccessModule(platformProfile, "trabalhos"));
});

Deno.test("mensuracao usa Entregaveis sem liberar Portfolio da plataforma", () => {
  const tenantAdmin = { ...activeProfile("admin"), empresa_plano: "business", empresa_is_plataforma: false };
  assert(!canAccessModule(tenantAdmin, "trabalhos"));
  assert(canAccessModule(tenantAdmin, "pecas"));
  assert(canReadResource(tenantAdmin, "MidiaPortfolio"));
  assert(canPerform(tenantAdmin, "create", "MidiaPortfolio"));

  const production = { ...activeProfile("producao"), empresa_plano: "business", empresa_is_plataforma: false };
  assert(canReadResource(production, "MidiaPortfolio"));
  assert(canPerform(production, "create", "MidiaPortfolio"));
  assert(canPerform(production, "update", "MidiaPortfolio"));
  assert(!canAccessModule(production, "trabalhos"));
});

Deno.test("matriz PRODUCAO permite somente modulos operacionais e bloqueia areas comerciais, sensiveis e configuracoes", () => {
  const profile = activeProfile("producao");
  assertEquals(getEffectiveModules(profile), [
    "hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao",
  ]);
  for (const module of ["hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao"]) {
    assert(canAccessModule(profile, module), `PRODUCAO deveria acessar ${module}`);
  }
  for (const module of ["clientes", "financeiro", "contratos", "configuracoes", "usuarios"]) {
    assert(!canAccessModule(profile, module), `PRODUCAO nao deveria acessar ${module}`);
  }
  assert(!canReadResource(profile, "Financeiro"));
  assert(canReadResource(profile, "ApontamentoHora"));
  assert(canPerform(profile, "create", "ApontamentoHora"));
  assert(canPerform(profile, "update", "ApontamentoHora"));
  assert(canPerform(profile, "archive", "ApontamentoHora"));
  assert(!canPerform(profile, "manage_users", "UsuarioAcesso"));
});

Deno.test("matriz COMERCIAL permite clientes, propostas, contratos e catalogo sem financeiro ou producao", () => {
  const profile = activeProfile("comercial");
  assertEquals(getEffectiveModules(profile), ["clientes", "propostas_ia", "contratos", "catalogo", "central_ia_comercial"]);
  for (const module of ["clientes", "propostas_ia", "contratos", "catalogo", "central_ia_comercial"]) {
    assert(canAccessModule(profile, module), `COMERCIAL deveria acessar ${module}`);
  }
  assert(canPerform(profile, "create", "Cliente"));
  assert(canPerform(profile, "update", "Cliente"));
  assert(canPerform(profile, "create", "Contrato"));
  assert(canPerform(profile, "update", "Contrato"));
  assert(!canPerform(profile, "delete", "Cliente"));
  assert(!canPerform(profile, "archive", "Cliente"));
  assert(!canReadResource(profile, "ApontamentoHora"));
  assert(!canPerform(profile, "create", "ApontamentoHora"));
  for (const module of ["hoje", "visao_geral", "projetos", "ciclos", "tarefas", "pecas", "roteiros_ia", "central_ia_producao", "financeiro", "configuracoes"]) {
    assert(!canAccessModule(profile, module), `COMERCIAL nao deveria acessar ${module}`);
  }
});

Deno.test("matriz FINANCEIRO acessa somente financeiro e contexto de leitura necessario", () => {
  const profile = activeProfile("financeiro");
  assertEquals(getEffectiveModules(profile), ["financeiro", "financeiro_caixa"]);
  assert(canAccessModule(profile, "financeiro"));
  assert(canAccessModule(profile, "financeiro_caixa"));
  assert(canReadResource(profile, "Financeiro"));
  assert(canReadResource(profile, "Cliente"));
  assert(canReadResource(profile, "Contrato"));
  assert(canReadResource(profile, "Projeto"));
  assert(canPerform(profile, "create", "Financeiro"));
  assert(canPerform(profile, "update", "Financeiro"));
  assert(!canPerform(profile, "update", "Cliente"));
  assert(!canPerform(profile, "update", "Contrato"));
  assert(!canPerform(profile, "use_ai", "CentralIA"));
  assert(!canPerform(profile, "use_ai", "PropostaIA"));
});

Deno.test("modulos efetivos respeitam papel, habilitacao e plano com Projetos obrigatorio para Produção", () => {
  assertEquals(getEffectiveModules(activeProfile("producao", ["hoje", "financeiro", "usuarios"])), ["hoje", "projetos"]);
  assertEquals(getEffectiveModules(activeProfile("comercial", ["clientes", "tarefas", "financeiro"])), ["clientes"]);
  assert(!canAccessModule(activeProfile("producao", ["financeiro"]), "financeiro"));
  assert(canAccessModule(activeProfile("producao", ["tarefas"]), "projetos"), "Perfil antigo de Produção deve receber Projetos automaticamente");
  assert(!canAccessModule(activeProfile("comercial", ["tarefas"]), "tarefas"));

  const startAdmin = { ...activeProfile("admin"), empresa_plano: "start" };
  assert(canAccessModule(startAdmin, "clientes"));
  assert(canAccessModule(startAdmin, "contratos"));
  assert(canAccessModule(startAdmin, "financeiro"));
  assert(canAccessModule(startAdmin, "roteiros_ia"));
  assert(!canAccessModule(startAdmin, "financeiro_caixa"));
  assert(!canAccessModule(startAdmin, "trabalhos"));

  const businessAdmin = { ...activeProfile("admin"), empresa_plano: "business" };
  assert(canAccessModule(businessAdmin, "financeiro"));
  assert(canAccessModule(businessAdmin, "roteiros_ia"));
  assert(canAccessModule(businessAdmin, "propostas_ia"));
  assert(!canAccessModule(businessAdmin, "trabalhos"));

});

Deno.test("login nativo sem perfil nao cria autorizacao nem faz bootstrap", async () => {
  const store = entities();
  const result = await resolveAccessProfile(user, store, { now: () => new Date("2027-01-01T00:00:00Z") });
  assertEquals(result.allowed, false);
  assertEquals(result.reason, "profile_missing");
  assertEquals(store.creates, 0);
  assertEquals(store.rows.length, 0);
});

Deno.test("login simultaneo sem perfil permanece somente leitura", async () => {
  const store = entities([], { createMode: "recover" });
  const results = await Promise.all([resolveAccessProfile(user, store), resolveAccessProfile(user, store)]);
  assert(results.every((result) => result.allowed === false && result.reason === "profile_missing"));
  assertEquals(store.creates, 0);
  assertEquals(store.rows.length, 0);
});

Deno.test("duplicidade falha fechada", async () => {
  const base = { user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo", papel: "admin", modulos_habilitados: ["usuarios"], arquivado: false };
  const result = await resolveAccessProfile(user, entities([{ id: "a", ...base }, { id: "b", ...base }]));
  assertEquals(result.reason, "duplicate_profile");
  assertEquals(result.allowed, false);
});

Deno.test("perfil permitido expoe somente o status de onboarding necessario ao roteamento", async () => {
  const store = entities([{
    id: "a", user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo",
    papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin], arquivado: false,
  }], {
    company: {
      onboarding_status: "pendente",
      onboarding_iniciado_em: "2026-10-30T10:00:00.000Z",
      onboarding_concluido_em: "",
      onboarding_ignorado_em: "",
    },
  });
  const result = await resolveAccessProfile(user, store, { touchLastAccess: false });
  assertEquals(result.allowed, true);
  const accessProfile = result.profile as any;
  assertEquals(accessProfile?.empresa_onboarding_status, "pendente");
  assertEquals(accessProfile?.empresa_onboarding_iniciado_em, "2026-10-30T10:00:00.000Z");
  assertEquals(accessProfile?.empresa_onboarding_concluido_em, "");
  assertEquals(accessProfile?.empresa_onboarding_ignorado_em, "");
});

Deno.test("inadimplencia SaaS expõe somente contexto de recuperação ao admin sem liberar backend geral", async () => {
  const store = entities([{
    id: "a", user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo",
    papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin], arquivado: false,
  }], {
    company: { status: "suspensa", suspensao_motivo: "inadimplencia_saas" },
  });
  const result = await resolveAccessProfile(user, store, { touchLastAccess: false });
  assertEquals(result.allowed, false);
  assertEquals(result.reason, "billing_recovery");
  const profile = result.profile as any;
  assertEquals(profile?.status, "ativo");
  assertEquals(profile?.empresa_billing_recovery_only, true);
  assertEquals(profile?.effectiveModules, ["configuracoes"]);
  assertEquals(result.rawProfile?.status, "suspenso");
  assertEquals(result.rawProfile?.modulos_habilitados, []);
});

Deno.test("inadimplencia SaaS nao libera funcionario nao-admin", async () => {
  const store = entities([{
    id: "a", user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo",
    papel: "financeiro", modulos_habilitados: ["financeiro"], arquivado: false,
  }], {
    company: { status: "suspensa", suspensao_motivo: "inadimplencia_saas" },
  });
  const result = await resolveAccessProfile(user, store, { touchLastAccess: false });
  assertEquals(result.allowed, false);
  assertEquals(result.reason, "company_inactive");
});

Deno.test("suspensao administrativa continua bloqueando inclusive admin", async () => {
  const store = entities([{
    id: "a", user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo",
    papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin], arquivado: false,
  }], {
    company: { status: "suspensa", suspensao_motivo: "administrativa" },
  });
  const result = await resolveAccessProfile(user, store, { touchLastAccess: false });
  assertEquals(result.allowed, false);
  assertEquals(result.reason, "company_inactive");
});

Deno.test("perfil historico arquivado nao duplica identidade e login reutiliza acesso principal", async () => {
  const principal = { id: "a", user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo", papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin], arquivado: false };
  const historical = { ...principal, id: "historico", status: "revogado", arquivado: true };
  const store = entities([principal, historical]);
  const result = await resolveAccessProfile(user, store);
  assertEquals(result.allowed, true);
  assertEquals(result.rawProfile?.id, "a");
  assertEquals(store.creates, 0);
});

Deno.test("selecao de tenant so autoriza identidade da empresa solicitada", async () => {
  const main = { id: "main", empresa_id: "empresa-teste", user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo", papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin], arquivado: false };
  const another = { ...main, id: "another", empresa_id: "empresa-externa" };
  const store = entities([main, another]);
  const withoutTenant = await resolveAccessProfile(user, store);
  assertEquals(withoutTenant.reason, "duplicate_profile");
  assertEquals(withoutTenant.allowed, false);
  const requested = await resolveAccessProfile(user, store, { empresaId: "empresa-teste" });
  assertEquals(requested.allowed, true);
  assertEquals(requested.rawProfile?.id, "main");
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
  const store = entities([], { listError: true });
  let failed = false;
  try { await resolveAccessProfile(user, store); } catch { failed = true; }
  assert(failed);
  assertEquals(store.creates, 0);
});

Deno.test("falha concorrente no touch de ultimo acesso nao bloqueia perfil ja validado", async () => {
  const store = entities([{
    id: "a", user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo",
    papel: "admin", modulos_habilitados: ["usuarios"], ultimo_acesso_em: "2026-01-01T00:00:00Z",
    arquivado: false,
  }], { updateError: true });

  const result = await resolveAccessProfile(user, store, { now: () => new Date("2027-01-01T00:00:00Z") });
  assertEquals(result.allowed, true);
  assertEquals(result.reason, "active");
});

Deno.test("falha ao vincular identidade nativa continua falhando fechada", async () => {
  const store = entities([{
    id: "a", user_id: "", email_normalizado: "admin@next.test", status: "ativo",
    papel: "admin", modulos_habilitados: ["usuarios"], arquivado: false,
  }], { updateError: true });

  let failed = false;
  try { await resolveAccessProfile(user, store); } catch { failed = true; }
  assert(failed);
});

Deno.test("consulta de perfil recupera 429 transitório sem liberar por fallback", async () => {
  const store = entities([{
    id: "a", user_id: "admin-1", email_normalizado: "admin@next.test", status: "ativo",
    papel: "admin", modulos_habilitados: ["usuarios"], ultimo_acesso_em: "2027-01-01T00:00:00Z",
    arquivado: false,
  }], { list429Failures: 2 });

  const result = await resolveAccessProfile(user, store, { now: () => new Date("2027-01-01T00:01:00Z") });
  assertEquals(result.allowed, true);
  assertEquals(store.listAttempts, 4);
});

Deno.test("consulta de perfil falha fechada quando 429 persiste", async () => {
  const store = entities([], { list429Failures: 6 });
  let failed = false;
  try { await resolveAccessProfile(user, store); } catch { failed = true; }
  assert(failed);
  assertEquals(store.creates, 0);
});

Deno.test("autorização rejeita leitura truncada antes de descartar perfis arquivados", async () => {
  const rows = Array.from({length:20},(_,i)=>({id:"p-"+i,user_id:user.id,email_normalizado:"admin@next.test",status:"ativo",papel:"admin",arquivado:i!==0}));
  let rejected=false;try{await resolveAccessProfile(user,entities(rows))}catch(error){rejected=Number((error as any).status)===503;}
  assert(rejected,"A autorização parcial não pode liberar um perfil");
});
Deno.test("autorização rejeita identidade fora do filtro e empresa com ID divergente",async()=>{
  const seeded=entities([{id:"profile",user_id:user.id,email_normalizado:"admin@next.test",status:"ativo",papel:"admin"}]);
  seeded.UsuarioAcesso.filter=async()=>[{id:"other",user_id:"other",email_normalizado:"other@test.invalid"}];
  let rejected=false;try{await resolveAccessProfile(user,seeded)}catch(error){rejected=Number((error as any).status)===503;}
  assert(rejected);
  const wrongCompany=entities([{id:"profile",user_id:user.id,email_normalizado:"admin@next.test",status:"ativo",papel:"admin"}],{company:{id:"foreign-company",is_plataforma:true}});
  assertEquals((await resolveAccessProfile(user,wrongCompany)).allowed,false);
});
