import { handleRequest } from "../../base44/functions/manageDiagnosticEvents/handler.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";

function assert(cond: unknown, message = "Assertion failed"): asserts cond { if (!cond) throw new Error(message); }
function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function state(role: "admin" | "producao" = "admin", company = "company-a") {
  const user = { id: "user-1", email: "operator@next.test", role: "user" };
  const profile = {
    id: "profile-1", empresa_id: company, user_id: user.id, email_normalizado: user.email,
    status: "ativo", papel: role, modulos_habilitados: [...ROLE_MAX_MODULES[role]],
    categorias_responsabilidade: [], arquivado: false,
  };
  const rows: any[] = [];
  const entities: Record<string, any> = {
    Empresa: {
      get: async (id: string) => id === company
        ? { id: company, nome: "Empresa", status: "ativa", plano: "business", limite_usuarios: 30, arquivado: false }
        : null,
      filter: async () => [{ id: company, nome: "Empresa", status: "ativa", plano: "business", limite_usuarios: 30 }],
    },
    UsuarioAcesso: {
      get: async (id: string) => id === "profile-1" ? profile : null,
      filter: async (query: any) => [profile].filter((item) =>
        Object.entries(query).every(([key, value]) => (item as any)[key] === value)),
    },
    EventoDiagnostico: {
      get: async (id: string) => rows.find((item) => item.id === id),
      create: async (data: any) => {
        const result = { ...data, id: `diag-${rows.length + 1}` };
        rows.push(result);
        return result;
      },
      update: async (id: string, patch: any) => {
        const row = rows.find((item) => item.id === id);
        if (!row) throw new Error("missing");
        Object.assign(row, patch);
        return { ...row };
      },
      filter: async (query: any, sort: string, max: number) => rows.filter((item) =>
        Object.entries(query).every(([key, value]) => {
          if (value && typeof value === "object" && "$ne" in value) return item[key] !== (value as any).$ne;
          return item[key] === value;
        })).sort((left, right) => String(right.ultima_ocorrencia).localeCompare(String(left.ultima_ocorrencia))).slice(0, max),
    },
  };
  return { user, profile, rows, deps: {
    createClient: () => ({ auth: { me: async () => user }, asServiceRole: { entities }, cleanup: () => {} }),
    now: () => new Date("2026-10-14T14:00:00Z"),
  }};
}
function request(body: Record<string, unknown>) {
  return new Request("http://nextos.test/manageDiagnosticEvents", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}
async function call(deps: any, body: Record<string, unknown>) {
  const response = await handleRequest(request(body), deps);
  return { status: response.status, data: await response.json() as any };
}

Deno.test("operador reporta erro no proprio workspace, mas nao acessa a Central", async () => {
  const s = state("producao");
  const r = await call(s.deps, { operation: "report", event: {
    modulo: "drive", operacao: "upload_arquivo", codigo: "DRIVE_UPLOAD_FAILED",
    mensagem: "Falha no Google Drive", severidade: "erro",
    empresa_id: "company-b", usuario_id: "admin-falso",
  } });
  equal(r.status, 200);
  equal(s.rows.length, 1);
  equal(s.rows[0].empresa_id, "company-a");
  equal(s.rows[0].usuario_id, "user-1");
  equal((await call(s.deps, { operation: "list" })).status, 403);
  equal((await call(s.deps, { operation: "set_status", id: s.rows[0].id, status: "resolvido" })).status, 403);
});

Deno.test("admin investiga e resolve; repeticao depois de resolvido abre nova ocorrencia", async () => {
  const s = state("admin");
  const event = { modulo: "drive", operacao: "upload_arquivo", codigo: "DRIVE_RESUMABLE_INIT_FAILED",
    etapa: "init_resumable", referencia_tipo: "PecaConteudo", referencia_id: "reel-01",
    mensagem: "Erro ao iniciar upload", severidade: "erro" };
  const first = await call(s.deps, { operation: "report", event });
  equal(first.status, 200);
  await call(s.deps, { operation: "report", event });
  equal(s.rows.length, 1);
  equal(s.rows[0].ocorrencias, 2);
  const listing = await call(s.deps, { operation: "list" });
  equal(listing.data.events.length, 1);
  equal(listing.data.events[0].ocorrencias, 2);
  const solved = await call(s.deps, { operation: "set_status", id: first.data.eventId, status: "resolvido", observacao_admin: "Erro corrigido e testado" });
  equal(solved.status, 200);
  equal(solved.data.event.status, "resolvido");
  await call(s.deps, { operation: "report", event });
  equal(s.rows.length, 2);
  equal(s.rows[1].status, "aberto");
});

Deno.test("o mesmo erro enviado pelo browser e backend nao conta duas vezes", async () => {
  const s = state("admin");
  const event = {
    modulo: "drive", operacao: "upload_arquivo", codigo: "DRIVE_UPLOAD_FAILED",
    etapa: "init_resumable", referencia_tipo: "PecaConteudo", referencia_id: "reel-01",
    correlation_id: "upload-id-1", mensagem: "Falha na mesma tentativa",
  };
  await call(s.deps, { operation: "report", event: { ...event, origem: "backend" } });
  await call(s.deps, { operation: "report", event: { ...event, origem: "interface" } });
  equal(s.rows.length, 1);
  equal(s.rows[0].ocorrencias, 1);
  await call(s.deps, { operation: "report", event: { ...event, correlation_id: "upload-id-2" } });
  equal(s.rows[0].ocorrencias, 2);
});

Deno.test("dados de terceiros sao sanitizados e referencia externa nao vaza", async () => {
  const s = state();
  const res = await call(s.deps, { operation: "report", event: {
    modulo: "drive", operacao: "upload_arquivo", codigo: "NETWORK_ERROR",
    mensagem: "Falha na URL https://site.test/auth?bearer=segredo EMAIL pessoa@exemplo.com",
    rota: "/os/pecas?senha=segredo", contexto: { accessToken: "SEGREDO", fileName: "comprovante.pdf", fileCount: 1, online: false },
  } });
  equal(res.status, 200);
  const contents = JSON.stringify(s.rows[0]);
  assert(!contents.includes("segredo"), "segredo vazou");
  assert(!contents.includes("pessoa@"), "email vazou");
  assert(!contents.includes("comprovante.pdf"), "nome de arquivo vazou");
  equal(s.rows[0].rota, "/os/pecas");
  equal(JSON.parse(s.rows[0].contexto).fileCount, 1);
});

Deno.test("administrador de outro tenant nao le nem atualiza os registros", async () => {
  const first = state("admin", "company-a");
  const second = state("admin", "company-b");
  const item = await call(first.deps, { operation: "report", event: { modulo: "drive", operacao: "upload_arquivo" } });
  second.rows.push({ ...first.rows[0] });
  equal((await call(second.deps, { operation: "list" })).data.events.length, 0);
  equal((await call(second.deps, { operation: "set_status", id: item.data.eventId, status: "resolvido" })).status, 404);
});

Deno.test("validacao de payload impede registro sem modulo e operacao", async () => {
  const s = state();
  const r = await call(s.deps, { operation: "report", event: { modulo: "", codigo: "E" } });
  equal(r.status, 400);
  equal(s.rows.length, 0);
});
