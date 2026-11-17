import { initializeCycleTasks, cycleTaskTemplates } from "../../base44/shared/cycle-task-initialization.ts";
import { handleRequest } from "../../base44/functions/initializeCycleTasks/handler.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";

function assert(ok: unknown, message = "Falha no teste"): asserts ok { if (!ok) throw new Error(message); }
function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Esperado ${JSON.stringify(expected)}; recebido ${JSON.stringify(actual)}`);
}

function setup(options: { role?: "admin" | "producao" | "financeiro", failOne?: boolean } = {}) {
  const role = options.role || "admin";
  const company = "empresa-teste";
  const user = { id: "user", email: "admin@next.test", role: "user" };
  const owner = { id: "owner", user_id: "uid-owner", nome: "Jacob Moraes", empresa_id: company, status: "ativo" };
  const planner = { id: "planner", user_id: "uid-plan", nome: "Planner Teste", empresa_id: company, status: "ativo" };
  const recorder = { id: "recorder", user_id: "uid-rec", nome: "João Franco", empresa_id: company, status: "ativo" };
  const editor = { id: "editor", user_id: "uid-ed", nome: "Douglas Angel", empresa_id: company, status: "ativo" };
  const publisher = { id: "publisher", user_id: "uid-pub", nome: "Publicador Teste", empresa_id: company, status: "ativo" };
  const profile = {
    ...owner, id: "profile-admin", user_id: user.id,
    email_normalizado: user.email, papel: role, modulos_habilitados: ROLE_MAX_MODULES[role],
    categorias_responsabilidade: [], arquivado: false,
  };
  const cycle: any = {
    id: "cycle-1", empresa_id: company, cliente_id: "client", produto_id: "product",
    responsavel_id: owner.id, responsaveis_ids: [owner.id], periodo_inicio: "2026-10-01", periodo_fim: "2026-10-31", prazo_do_mes: "2026-10-31",
    status_do_ciclo: "planejamento",
  };
  const product = { id: "product", empresa_id: company, nome_produto: "Plano 4 Reels", qtd_videos: 4 };
  const tasks: any[] = [];
  let next = 1;
  let fail = options.failOne || false;
  const entities: any = {
    UsuarioAcesso: {
      get: async (id: string) => id === profile.id ? profile : null,
      filter: async (query: any) => query.user_id ? [profile] : query.status === "ativo" ? [owner, planner, recorder, editor, publisher] : [profile],
    },
    Empresa: {
      get: async (id: string) => id === company ? { id, status: "ativa", plano: "business", nome: "Next" } : null,
      filter: async () => [{ id: company, status: "ativa", plano: "business" }],
    },
    CicloMensal: {
      get: async (id: string) => id === cycle.id ? cycle : null,
      update: async (_id: string, patch: any) => Object.assign(cycle, patch),
    },
    Catalogo: { get: async (id: string) => id === product.id ? product : null },
    Tarefa: {
      filter: async () => [...tasks],
      create: async (data: any) => {
        if (fail && data.ordem === 4) { fail = false; throw new Error("temporary write failure"); }
        const saved = { ...data, id: `task-${next++}` };
        tasks.push(saved);
        return saved;
      },
    },
    EventoDiagnostico: {
      filter: async () => [],
      create: async (data: any) => ({ ...data, id: "diag" }),
    },
  };
  const deps = {
    createClient: () => ({ auth: { me: async () => user }, asServiceRole: { entities }, cleanup: () => undefined }),
    log: () => undefined,
  };
  const request = (payload: any) => new Request("http://test/initializeCycleTasks", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: "start_cycle", cycleId: cycle.id, planningId: planner.id, recordingIds: [recorder.id], editingId: editor.id, publishingId: publisher.id, ...payload }),
  });
  return { company, cycle, tasks, product, entities, deps, request };
}

Deno.test("iniciar ciclo salva sete tarefas e vincula nomes e perfis canonicos", async () => {
  const s = setup();
  const response = await handleRequest(s.request({}), s.deps);
  equal(response.status, 200);
  const body = await response.json();
  equal(body.created, 7);
  equal(body.tasks.length, 7);
  equal(body.cycle.total_tarefas, 7);
  equal(body.cycle.responsavel_id, "planner");
  equal(body.tasks[0].ciclo_mensal_id, "cycle-1");
  equal(body.tasks[0].cliente_id, "client");
  equal(s.tasks.find((task) => task.ordem === 1)?.responsavel_id, "planner");
  equal(s.tasks.find((task) => task.ordem === 2)?.responsavel_id, "planner");
  equal(s.tasks.find((task) => task.ordem === 3)?.responsavel_id, "planner");
  equal(s.tasks.find((task) => task.ordem === 4)?.responsavel_id, "recorder");
  equal(s.tasks.find((task) => task.ordem === 5)?.responsavel_id, "recorder");
  equal(s.tasks.find((task) => task.ordem === 6)?.responsavel_id, "editor");
  equal(s.tasks.find((task) => task.ordem === 6)?.responsavel_nome_snapshot, "Douglas Angel");
  equal(s.tasks.find((task) => task.ordem === 7)?.responsavel_id, "publisher");
  equal(s.tasks.find((task) => task.ordem === 7)?.responsavel_nome_snapshot, "Publicador Teste");
  // 3 dias uteis para briefing/pautas e mais 2 uteis para roteiro (outubro/2026).
  // Os marcos existentes de gravacao, edicao e publicacao permanecem independentes.
  equal(s.tasks.map((task) => task.prazo), [
    "2026-10-06", "2026-10-06", "2026-10-08", "2026-10-02",
    "2026-10-03", "2026-10-05", "2026-10-07",
  ]);
  equal(s.cycle.responsavel_id, "planner");
  equal(s.cycle.responsaveis_ids, ["planner", "recorder", "editor", "publisher"]);
  equal(s.cycle.responsavel_nome_snapshot, "Planner Teste");
  equal(s.cycle.total_tarefas, 7);
});

Deno.test("a mesma pessoa pode assumir as quatro etapas e o ciclo fica com um unico responsavel", async () => {
  const s = setup();
  const response = await handleRequest(s.request({
    planningId: "planner",
    recordingIds: ["planner"],
    editingId: "planner",
    publishingId: "planner",
  }), s.deps);
  equal(response.status, 200);
  equal(new Set(s.tasks.map((task) => task.responsavel_id)).size, 1);
  equal(s.tasks.every((task) => task.responsavel_id === "planner"), true);
  equal(s.cycle.responsavel_id, "planner");
  equal(s.cycle.responsaveis_ids, ["planner"]);
});

Deno.test("backend limita gravacao a um responsavel mesmo se cliente antigo enviar varios", async () => {
  const s = setup();
  const response = await handleRequest(s.request({
    recordingIds: ["recorder", "owner", "publisher"],
  }), s.deps);
  equal(response.status, 200);
  equal(s.tasks.find((task) => task.ordem === 4)?.responsaveis_ids, ["recorder"]);
  equal(s.tasks.find((task) => task.ordem === 5)?.responsaveis_ids, ["recorder"]);
  equal(s.cycle.responsaveis_ids, ["planner", "recorder", "editor", "publisher"]);
});

Deno.test("formato antigo usa responsavel principal para planejamento e publicacao", async () => {
  const s = setup();
  const response = await handleRequest(s.request({ planningId: "", publishingId: "" }), s.deps);
  equal(response.status, 200);
  equal(s.tasks.find((task) => task.ordem === 1)?.responsavel_id, "owner");
  equal(s.tasks.find((task) => task.ordem === 2)?.responsavel_id, "owner");
  equal(s.tasks.find((task) => task.ordem === 3)?.responsavel_id, "owner");
  equal(s.tasks.find((task) => task.ordem === 7)?.responsavel_id, "owner");
  equal(s.cycle.responsavel_id, "owner");
  equal(s.cycle.responsaveis_ids, ["owner", "recorder", "editor"]);
});

Deno.test("duplo clique nao cria novas tarefas nem reescreve concluida", async () => {
  const s = setup();
  const [first, second] = await Promise.all([
    handleRequest(s.request({}), s.deps), handleRequest(s.request({}), s.deps),
  ]);
  equal(first.status, 200);
  equal(second.status, 200);
  equal(s.tasks.length, 7);
  s.tasks[0].status = "concluida";
  const repeated = await handleRequest(s.request({}), s.deps);
  equal(repeated.status, 200);
  equal((await repeated.json()).created, 0);
  equal(s.tasks[0].status, "concluida");
  equal(s.cycle.tarefas_concluidas, 1);
});

Deno.test("queda na metade preserva tarefas criadas e recupera sem duplicar", async () => {
  const s = setup({ failOne: true });
  const first = await handleRequest(s.request({}), s.deps);
  equal(first.status, 503);
  assert(s.tasks.length > 0 && s.tasks.length < 7);
  const second = await handleRequest(s.request({}), s.deps);
  equal(second.status, 200);
  equal(s.tasks.length, 7);
  equal(new Set(s.tasks.map((task) => task.ordem)).size, 7);
});

Deno.test("nao aceita responsavel inativo e nao permite iniciar ciclo de outro tenant", async () => {
  const s = setup();
  const invalid = await handleRequest(s.request({ recordingIds: ["perfil-inexistente"] }), s.deps);
  equal(invalid.status, 503);
  equal(s.tasks.length, 0);
  s.cycle.empresa_id = "outro-tenant";
  const crossTenant = await handleRequest(s.request({}), s.deps);
  equal(crossTenant.status, 404);
  equal(s.tasks.length, 0);
});

Deno.test("perfil financeiro nao pode iniciar producao", async () => {
  const s = setup({ role: "financeiro" });
  const response = await handleRequest(s.request({}), s.deps);
  equal(response.status, 403);
  equal(s.tasks.length, 0);
});

Deno.test("produto preserva numero de reels no roteiro", () => {
  const names = cycleTaskTemplates({ entregaveis: [{ tipo: "reels", quantidade: 8 }] }).map((row) => row.titulo);
  assert(names.some((name) => name.includes("8 vídeos")));
});
