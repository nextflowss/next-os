import { handleRequest } from "../../base44/functions/manageNextOSAccess/handler.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition { if (!condition) throw new Error(message); }
function assertEquals(actual: unknown, expected: unknown) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`); }

function profile(id: string, email: string, overrides: Record<string, unknown> = {}) {
  return { id, user_id: id.replace("access", "user"), email_normalizado: email, nome: email, status: "ativo", papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin], categorias_responsabilidade: [], arquivado: false, ...overrides };
}

function setup(options: { nativeRole?: string; profiles?: any[]; users?: any[]; listError?: boolean; inviteErrorStatus?: number; plan?: string } = {}) {
  const currentUser = { id: "user-1", email: "admin@next.test", role: options.nativeRole || "admin", full_name: "Admin" };
  const profiles = (options.profiles || [profile("access-1", "admin@next.test", { user_id: "user-1" }), profile("access-2", "target@next.test", { user_id: "user-2", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao] })]).map((item) => ({ empresa_id: "empresa-teste", ...item }));
  const users = (options.users || [{ id: "user-1", email: "admin@next.test", role: "admin" }, { id: "user-2", email: "target@next.test", role: "user" }]).map((item) => ({ ...item }));
  const events: any[] = [];
  const invitations: any[] = [];
  const deletedUsers: string[] = [];
  const usuarioEntity = {
    list: async () => {
      if (options.listError) throw new Error("private-database-detail");
      return profiles;
    },
    filter: async (query: Record<string, unknown>) => {
      if (options.listError) throw new Error("private-database-detail");
      return profiles.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value));
    },
    get: async (id: string) => profiles.find((row) => row.id === id) || null,
    create: async (data: Record<string, unknown>) => { const row = { id: `access-${profiles.length + 1}`, ...data }; profiles.push(row); return row; },
    update: async (id: string, patch: Record<string, unknown>) => { const row = profiles.find((item) => item.id === id); Object.assign(row, patch); return row; },
  };
  const entities = {
    Empresa: { get: async (id: string) => id === "empresa-teste" ? { id, nome: "Empresa Teste", status: "ativa", plano: options.plan || "interno", is_plataforma: true, arquivado: false } : null },
    UsuarioAcesso: usuarioEntity,
    User: {
      list: async () => users,
      delete: async (id: string) => { deletedUsers.push(id); const index = users.findIndex((item) => item.id === id); if (index >= 0) users.splice(index, 1); return { id }; },
    },
    EventoSistema: { create: async (data: any) => { events.push(data); return data; } },
  };
  return {
    profiles, users, events, invitations, deletedUsers,
    deps: { createClient: () => ({
      auth: { me: async () => currentUser },
      users: { inviteUser: async (email: string, role: string) => {
        if (options.inviteErrorStatus) throw { response: { status: options.inviteErrorStatus } };
        invitations.push({ email, role });
      } },
      asServiceRole: { entities }, cleanup: () => undefined,
    }), now: () => new Date("2027-01-01T00:00:00Z") },
  };
}

function request(operation: string, body: Record<string, unknown> = {}) {
  return new Request("http://nextos.test/manageNextOSAccess", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation, ...body }) });
}
async function result(response: Response) { return { status: response.status, body: await response.json() as Record<string, any> }; }

Deno.test("lista workspaces autorizados da mesma identidade sem escolher tenant arbitrariamente", async () => {
  const profiles = [
    profile("access-1", "admin@next.test", { user_id: "user-1", empresa_id: "empresa-a" }),
    profile("access-2", "admin@next.test", { user_id: "user-1", empresa_id: "empresa-b", papel: "producao", modulos_habilitados: ROLE_MAX_MODULES.producao }),
    profile("access-3", "admin@next.test", { user_id: "user-1", empresa_id: "empresa-c", status: "revogado" }),
  ];
  const entities = {
    UsuarioAcesso: {
      filter: async (query: Record<string, unknown>) => profiles.filter((row: Record<string, any>) => Object.entries(query).every(([key, value]) => row[key] === value)),
    },
    Empresa: {
      get: async (id: string) => ({
        id,
        nome: id === "empresa-a" ? "Empresa A" : id === "empresa-b" ? "Empresa B" : "Empresa C",
        status: "ativa",
        plano: id === "empresa-a" ? "pro" : "business",
        arquivado: false,
      }),
    },
  };
  const response = await result(await handleRequest(request("list_my_workspaces"), {
    createClient: () => ({
      auth: { me: async () => ({ id: "user-1", email: "admin@next.test", role: "user" }) },
      asServiceRole: { entities },
      cleanup: () => undefined,
    }),
  }));
  assertEquals(response.status, 200);
  assertEquals(response.body.workspaces.map((item: any) => item.empresaId), ["empresa-a", "empresa-b"]);
  assertEquals(response.body.workspaces[0].nome, "Empresa A");
});

Deno.test("Start não habilita notificações integradas de WhatsApp", async () => {
  const state = setup({ plan: "start" });
  const response = await result(await handleRequest(request("update_access_profile", {
    id: "access-2",
    whatsapp_numero_autorizado: "5598988887777",
    whatsapp_notificacoes_habilitadas: true,
  }), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "WHATSAPP_PLAN_REQUIRED");
});

Deno.test("Business usa WhatsApp integrado mas não habilita agente de IA", async () => {
  const state = setup({ plan: "business" });
  const response = await result(await handleRequest(request("update_access_profile", {
    id: "access-2",
    whatsapp_numero_autorizado: "5598988887777",
    whatsapp_agente_habilitado: true,
  }), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "WHATSAPP_AGENT_PLAN_REQUIRED");
});

Deno.test("Pro habilita notificações e agente de IA no WhatsApp", async () => {
  const state = setup({ plan: "pro" });
  const response = await result(await handleRequest(request("update_access_profile", {
    id: "access-2",
    whatsapp_numero_autorizado: "5598988887777",
    whatsapp_agente_habilitado: true,
    whatsapp_notificacoes_habilitadas: true,
    whatsapp_notificacoes_tipos: ["tarefas"],
  }), state.deps));
  assertEquals(response.status, 200);
  const persisted = state.profiles.find((item) => item.id === "access-2");
  assertEquals(persisted.whatsapp_agente_habilitado, true);
  assertEquals(persisted.whatsapp_notificacoes_habilitadas, true);
});

Deno.test("supervisor geral só persiste em perfil admin", async () => {
  const state = setup({
    plan: "interno",
    profiles: [
      profile("access-1", "admin@next.test", { user_id: "user-1" }),
      profile("access-2", "target@next.test", { user_id: "user-2", papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin] }),
    ],
  });
  const enabled = await result(await handleRequest(request("update_access_profile", {
    id: "access-2",
    papel: "admin",
    whatsapp_numero_autorizado: "5598988887777",
    whatsapp_notificacoes_habilitadas: true,
    whatsapp_notificacoes_tipos: ["tarefas"],
    whatsapp_supervisor_geral: true,
  }), state.deps));
  assertEquals(enabled.status, 200);
  assertEquals(state.profiles.find((item) => item.id === "access-2").whatsapp_supervisor_geral, true);
  assertEquals(enabled.body.profile.whatsapp_supervisor_geral, true);

  const downgraded = await result(await handleRequest(request("update_access_profile", {
    id: "access-2",
    papel: "producao",
    modulos_habilitados: [...ROLE_MAX_MODULES.producao],
    categorias_responsabilidade: [],
    whatsapp_numero_autorizado: "5598988887777",
    whatsapp_notificacoes_habilitadas: true,
    whatsapp_notificacoes_tipos: ["tarefas"],
    whatsapp_supervisor_geral: true,
  }), state.deps));
  assertEquals(downgraded.status, 200);
  assertEquals(state.profiles.find((item) => item.id === "access-2").whatsapp_supervisor_geral, false);
});

Deno.test("convite nativo pode ser solicitado pelo admin do Next OS e e idempotente", async () => {
  const appAdmin = setup({ nativeRole: "user", users: [{ id: "user-1", email: "admin@next.test", role: "user" }] });
  const allowed = await result(await handleRequest(request("invite_native_user", { id: "access-2" }), appAdmin.deps));
  assertEquals(allowed.status, 200);
  assertEquals(appAdmin.invitations.length, 1);

  const state = setup({ users: [{ id: "user-1", email: "admin@next.test", role: "admin" }] });
  const first = await result(await handleRequest(request("invite_native_user", { id: "access-2" }), state.deps));
  const second = await result(await handleRequest(request("invite_native_user", { id: "access-2" }), state.deps));
  assertEquals(first.status, 200);
  assertEquals(second.body.alreadyCompleted, true);
  assertEquals(state.invitations.length, 1);
  assertEquals(state.events.filter((event) => event.acao === "user_invited").length, 1);
});

Deno.test("nova tentativa reutiliza convite oficial sem afirmar entrega", async () => {
  const state = setup({
    profiles: [
      profile("access-1", "admin@next.test", { user_id: "user-1" }),
      profile("access-2", "target@next.test", { user_id: "", status: "convidado", convite_nativo_enviado_em: "2026-12-31T00:00:00Z", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao] }),
    ],
    users: [{ id: "user-1", email: "admin@next.test", role: "admin" }],
  });
  const response = await result(await handleRequest(request("retry_native_invite", { id: "access-2" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.invited, true);
  assertEquals(response.body.retry, true);
  assertEquals(state.invitations.length, 1);
  assertEquals(state.events.filter((event) => event.acao === "user_invite_retried").length, 1);
});

Deno.test("conta nativa existente e vinculada sem falso positivo de convite", async () => {
  const state = setup({
    profiles: [
      profile("access-1", "admin@next.test", { user_id: "user-1" }),
      profile("access-2", "target@next.test", { user_id: "", status: "convidado", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao] }),
    ],
    users: [{ id: "user-1", email: "admin@next.test", role: "admin" }, { id: "user-existing", email: "target@next.test", role: "user" }],
  });
  const response = await result(await handleRequest(request("invite_native_user", { id: "access-2" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.invited, false);
  assertEquals(response.body.nativeAccountExists, true);
  assertEquals(state.invitations.length, 0);
  assertEquals(state.profiles.find((item) => item.id === "access-2").user_id, "user-existing");
  assertEquals(state.profiles.find((item) => item.id === "access-2").convite_nativo_enviado_em, undefined);
});

Deno.test("falha do provedor de convite nao grava timestamp nem evento de sucesso", async () => {
  const state = setup({ users: [{ id: "user-1", email: "admin@next.test", role: "admin" }], inviteErrorStatus: 500 });
  const response = await result(await handleRequest(request("invite_native_user", { id: "access-2" }), state.deps));
  assertEquals(response.status, 502);
  assertEquals(response.body.code, "NATIVE_INVITE_FAILED");
  assertEquals(state.profiles.find((item) => item.id === "access-2").convite_nativo_enviado_em, undefined);
  assertEquals(state.events.filter((event) => event.acao === "user_invited").length, 0);
});

Deno.test("reativacao sem conta nativa volta para convidado", async () => {
  const state = setup({
    profiles: [
      profile("access-1", "admin@next.test", { user_id: "user-1" }),
      profile("access-2", "target@next.test", { user_id: "", status: "revogado", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao] }),
    ],
    users: [{ id: "user-1", email: "admin@next.test", role: "admin" }],
  });
  const response = await result(await handleRequest(request("reactivate", { id: "access-2" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.profile.status, "convidado");
  assertEquals(state.profiles.find((item) => item.id === "access-2").user_id, "");
  assertEquals(state.events.filter((event) => event.acao === "user_access_reactivation_pending_invite").length, 1);
});

Deno.test("reativacao com conta nativa restaura ativo e vinculo", async () => {
  const state = setup({
    profiles: [
      profile("access-1", "admin@next.test", { user_id: "user-1" }),
      profile("access-2", "target@next.test", { user_id: "", status: "suspenso", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao] }),
    ],
    users: [{ id: "user-1", email: "admin@next.test", role: "admin" }, { id: "native-target", email: "target@next.test", role: "user" }],
  });
  const response = await result(await handleRequest(request("reactivate", { id: "access-2" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.profile.status, "ativo");
  assertEquals(state.profiles.find((item) => item.id === "access-2").user_id, "native-target");
});

Deno.test("auto suspensao, auto revogacao e rebaixamento proprio sao bloqueados", async () => {
  for (const [operation, body] of [
    ["suspend", { id: "access-1" }], ["revoke", { id: "access-1" }],
    ["update_access_profile", { id: "access-1", papel: "producao", nome: "Admin", modulos_habilitados: ROLE_MAX_MODULES.producao, categorias_responsabilidade: [] }],
  ] as const) {
    const state = setup();
    const response = await result(await handleRequest(request(operation, body), state.deps));
    assertEquals(response.status, 409);
    assertEquals(response.body.code, "SELF_ACCESS_CHANGE_FORBIDDEN");
  }
});

Deno.test("ultimo admin ativo permanece protegido", async () => {
  const state = setup({ profiles: [profile("access-1", "admin@next.test", { user_id: "user-1" }), profile("access-2", "target@next.test", { user_id: "user-2", papel: "producao", modulos_habilitados: ROLE_MAX_MODULES.producao })] });
  const response = await result(await handleRequest(request("update_access_profile", { id: "access-1", papel: "producao", nome: "Admin", modulos_habilitados: ROLE_MAX_MODULES.producao, categorias_responsabilidade: [] }), state.deps));
  assertEquals(response.status, 409);
});

Deno.test("remocao nativa exige revogacao previa e frase exata", async () => {
  const state = setup();
  const beforeRevoke = await result(await handleRequest(request("remove_native_user", { id: "access-2", confirmation: "REMOVER target@next.test" }), state.deps));
  assertEquals(beforeRevoke.status, 409);
  state.profiles.find((item) => item.id === "access-2").status = "revogado";
  const wrong = await result(await handleRequest(request("remove_native_user", { id: "access-2", confirmation: "REMOVER" }), state.deps));
  const removed = await result(await handleRequest(request("remove_native_user", { id: "access-2", confirmation: "REMOVER target@next.test" }), state.deps));
  assertEquals(wrong.status, 400);
  assertEquals(removed.status, 200);
  assert(state.events.some((event) => event.acao === "access_operation_failed"));
  assertEquals(state.deletedUsers, ["user-2"]);
  assertEquals(state.profiles.find((item) => item.id === "access-2").user_id, "");
});

Deno.test("ultimo administrador nativo nao pode ser removido", async () => {
  const state = setup({
    profiles: [profile("access-1", "operator@next.test", { user_id: "operator", papel: "admin" }), profile("access-2", "last@next.test", { user_id: "last", papel: "producao", status: "revogado", modulos_habilitados: ROLE_MAX_MODULES.producao })],
    users: [{ id: "operator", email: "operator@next.test", role: "user" }, { id: "last", email: "last@next.test", role: "admin" }],
  });
  (state.deps as any).createClient = () => ({
    auth: { me: async () => ({ id: "operator", email: "operator@next.test", role: "admin" }) },
    users: { inviteUser: async () => undefined },
    asServiceRole: { entities: {
      Empresa: { get: async (id: string) => id === "empresa-teste" ? { id, nome: "Empresa Teste", status: "ativa", plano: "interno", is_plataforma: true, arquivado: false } : null },
      UsuarioAcesso: { list: async () => state.profiles, filter: async (query: any) => state.profiles.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value)), get: async (id: string) => state.profiles.find((row) => row.id === id), update: async (id: string, patch: any) => { const row = state.profiles.find((item) => item.id === id); Object.assign(row, patch); return row; } },
      User: { list: async () => state.users, delete: async () => undefined },
      EventoSistema: { create: async () => undefined },
    } },
    cleanup: () => undefined,
  });
  const response = await result(await handleRequest(request("remove_native_user", { id: "access-2", confirmation: "REMOVER last@next.test" }), state.deps));
  assertEquals(response.status, 409);
  assertEquals(response.body.code, "LAST_NATIVE_ADMIN");
});

Deno.test("falha de consulta de perfil nao vira lista vazia permissiva", async () => {
  const state = setup({ listError: true });
  const response = await result(await handleRequest(request("resolve_current_access"), state.deps));
  assertEquals(response.status, 500);
  assert(!JSON.stringify(response.body).includes("private-database-detail"));
});

Deno.test("diretório de responsáveis expõe somente identidade operacional mínima", async () => {
  const state = setup({ profiles: [
    profile("access-1", "admin@next.test", { user_id: "user-1" }),
    profile("access-2", "editor@next.test", { user_id: "user-2", nome: "Editor", papel: "producao", modulos_habilitados: ROLE_MAX_MODULES.producao, categorias_responsabilidade: ["edicao"] }),
    profile("access-3", "suspended@next.test", { user_id: "user-3", nome: "Suspenso", papel: "producao", status: "suspenso", modulos_habilitados: ROLE_MAX_MODULES.producao }),
  ] });
  const response = await result(await handleRequest(request("list_responsible_directory", { resource: "Tarefa" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.profiles.map((item: any) => item.nome), ["admin@next.test", "Editor", "Suspenso"]);
  const editor = response.body.profiles.find((item: any) => item.id === "access-2");
  assert(editor.eligibleResources.includes("Tarefa"));
  assert(!editor.eligibleResources.includes("Contrato"));
  assert(!("email_normalizado" in editor));
  assert(!("observacoes" in editor));
});

Deno.test("diretório de contratos exige módulo efetivo para o responsável", async () => {
  const state = setup({ profiles: [
    profile("access-1", "admin@next.test", { user_id: "user-1" }),
    profile("access-2", "eligible@next.test", { user_id: "user-2", nome: "Elegível", papel: "comercial", modulos_habilitados: ["contratos"] }),
    profile("access-3", "without@next.test", { user_id: "user-3", nome: "Sem módulo", papel: "comercial", modulos_habilitados: ["clientes"] }),
  ] });
  const response = await result(await handleRequest(request("list_responsible_directory", { resource: "Contrato" }), state.deps));
  assertEquals(response.status, 200);
  const eligible = response.body.profiles.find((item: any) => item.id === "access-2");
  const without = response.body.profiles.find((item: any) => item.id === "access-3");
  assert(eligible.eligibleResources.includes("Contrato"));
  assert(!without.eligibleResources.includes("Contrato"));
});

Deno.test("criacao concorrente da mesma autorizacao preserva um unico perfil ativo", async () => {
  const state = setup({ profiles: [profile("access-1", "admin@next.test", { user_id: "user-1" })] });
  const body = { email: "staff@next.test", nome: "Funcionaria", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao], categorias_responsabilidade: [] };
  const responses = await Promise.all([
    handleRequest(request("create_access_profile", body), state.deps),
    handleRequest(request("create_access_profile", body), state.deps),
  ]);
  const status = responses.map((response) => response.status).sort();
  assertEquals(status, [200, 409]);
  assertEquals(state.profiles.filter((row) => row.email_normalizado === body.email && row.arquivado !== true && row.status !== "revogado").length, 1);
});

Deno.test("cadastro nao duplica email de perfil revogado: exige reativacao", async () => {
  const state = setup({ profiles: [
    profile("access-1", "admin@next.test", { user_id: "user-1" }),
    profile("access-2", "staff@next.test", { user_id: "user-2", status: "revogado", papel: "producao", modulos_habilitados: ROLE_MAX_MODULES.producao }),
  ] });
  const response = await result(await handleRequest(request("create_access_profile", {
    email: " STAFF@NEXT.TEST ", nome: "Funcionario", papel: "producao",
    modulos_habilitados: [...ROLE_MAX_MODULES.producao], categorias_responsabilidade: [],
  }), state.deps));
  assertEquals(response.status, 409);
  assertEquals(response.body.code, "EMAIL_PREVIOUSLY_AUTHORIZED");
  assertEquals(state.profiles.length, 2);
  assertEquals(state.profiles.find((row) => row.id === "access-2")?.status, "revogado");
});

Deno.test("arquivo historico nao impede cadastro canonico de mesmo email", async () => {
  const state = setup({ profiles: [
    profile("access-1", "admin@next.test", { user_id: "user-1" }),
    profile("access-2", "staff@next.test", { user_id: "user-2", status: "revogado", arquivado: true, papel: "producao", modulos_habilitados: ROLE_MAX_MODULES.producao }),
  ] });
  const response = await result(await handleRequest(request("create_access_profile", {
    email: "STAFF@NEXT.TEST", nome: "Funcionario", papel: "producao",
    modulos_habilitados: [...ROLE_MAX_MODULES.producao], categorias_responsabilidade: [],
  }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(state.profiles.filter((row) => row.email_normalizado === "staff@next.test" && row.arquivado !== true).length, 1);
});

Deno.test("reativar registro duplicado ou arquivado nao recupera acesso", async () => {
  const state = setup({ profiles: [
    profile("access-1", "admin@next.test", { user_id: "user-1" }),
    profile("access-2", "staff@next.test", { user_id: "user-2", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao] }),
    profile("access-3", "staff@next.test", { user_id: "", status: "revogado", papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao] }),
    profile("access-4", "removed@next.test", { user_id: "", status: "revogado", arquivado: true, papel: "producao", modulos_habilitados: [...ROLE_MAX_MODULES.producao] }),
  ] });
  const duplicate = await handleRequest(request("reactivate", { id: "access-3" }), state.deps);
  const archived = await handleRequest(request("reactivate", { id: "access-4" }), state.deps);
  assertEquals(duplicate.status, 409);
  assertEquals(archived.status, 404);
  assertEquals(state.profiles.filter((row) => row.email_normalizado === "staff@next.test" && row.status === "ativo").length, 1);
});
Deno.test("WhatsApp do agente e normalizado e salvo somente com autorizacao explicita", async () => {
  const state = setup({ profiles: [profile("access-1", "admin@next.test", { user_id: "user-1" })] });
  const response = await result(await handleRequest(request("create_access_profile", {
    email: "whatsapp@next.test", nome: "WhatsApp User", papel: "producao",
    modulos_habilitados: [...ROLE_MAX_MODULES.producao], categorias_responsabilidade: [],
    whatsapp_numero_autorizado: "(98) 98888-7777", whatsapp_agente_habilitado: true,
  }), state.deps));
  assertEquals(response.status, 200);
  const created = state.profiles.find((item) => item.email_normalizado === "whatsapp@next.test");
  assertEquals(created.whatsapp_numero_autorizado, "5598988887777");
  assertEquals(created.whatsapp_agente_habilitado, true);
});

Deno.test("notificacoes WhatsApp sao independentes do agente e salvam preferencias", async () => {
  const state = setup({ profiles: [profile("access-1", "admin@next.test", { user_id: "user-1" })] });
  const response = await result(await handleRequest(request("create_access_profile", {
    email: "notifica@next.test", nome: "Notifica", papel: "producao",
    modulos_habilitados: [...ROLE_MAX_MODULES.producao], categorias_responsabilidade: [],
    whatsapp_numero_autorizado: "(98) 98888-7766",
    whatsapp_agente_habilitado: false,
    whatsapp_notificacoes_habilitadas: true,
    whatsapp_notificacoes_tipos: ["tarefas", "agenda", "aprovacoes", "projetos"],
  }), state.deps));
  assertEquals(response.status, 200);
  const created = state.profiles.find((item) => item.email_normalizado === "notifica@next.test");
  assertEquals(created.whatsapp_numero_autorizado, "5598988887766");
  assertEquals(created.whatsapp_agente_habilitado, false);
  assertEquals(created.whatsapp_notificacoes_habilitadas, true);
  assertEquals(created.whatsapp_notificacoes_tipos, ["tarefas", "agenda", "aprovacoes", "projetos"]);
});

Deno.test("nao habilita notificacoes WhatsApp sem numero", async () => {
  const state = setup({ profiles: [profile("access-1", "admin@next.test", { user_id: "user-1" })] });
  const response = await result(await handleRequest(request("create_access_profile", {
    email: "notifica-semnumero@next.test", nome: "Sem Numero", papel: "producao",
    modulos_habilitados: [...ROLE_MAX_MODULES.producao], categorias_responsabilidade: [],
    whatsapp_numero_autorizado: "",
    whatsapp_agente_habilitado: false,
    whatsapp_notificacoes_habilitadas: true,
    whatsapp_notificacoes_tipos: ["tarefas"],
  }), state.deps));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "WHATSAPP_NUMBER_REQUIRED");
});

Deno.test("nao habilita agente sem numero de WhatsApp", async () => {
  const state = setup({ profiles: [profile("access-1", "admin@next.test", { user_id: "user-1" })] });
  const response = await result(await handleRequest(request("create_access_profile", {
    email: "semnumero@next.test", nome: "Sem Numero", papel: "producao",
    modulos_habilitados: [...ROLE_MAX_MODULES.producao], categorias_responsabilidade: [],
    whatsapp_numero_autorizado: "", whatsapp_agente_habilitado: true,
  }), state.deps));
  assertEquals(response.status, 400);
  assertEquals(response.body.code, "WHATSAPP_NUMBER_REQUIRED");
});

Deno.test("mesmo numero de WhatsApp nao pode identificar dois usuarios do mesmo tenant", async () => {
  const state = setup({ profiles: [
    profile("access-1", "admin@next.test", { user_id: "user-1" }),
    profile("access-2", "first@next.test", { user_id: "user-2", papel: "producao", modulos_habilitados: ROLE_MAX_MODULES.producao, whatsapp_numero_autorizado: "5598988887777", whatsapp_agente_habilitado: true }),
  ] });
  const response = await result(await handleRequest(request("create_access_profile", {
    email: "second@next.test", nome: "Segundo", papel: "producao",
    modulos_habilitados: [...ROLE_MAX_MODULES.producao], categorias_responsabilidade: [],
    whatsapp_numero_autorizado: "98 98888-7777", whatsapp_agente_habilitado: true,
  }), state.deps));
  assertEquals(response.status, 409);
  assertEquals(response.body.code, "WHATSAPP_NUMBER_ALREADY_AUTHORIZED");
});
