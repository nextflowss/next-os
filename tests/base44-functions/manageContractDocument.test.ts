import { handleRequest } from "../../base44/functions/manageContractDocument/entry.ts";
import { ROLE_MAX_MODULES } from "../../base44/functions/_shared/nextos-access.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

const completeCompany = {
  id: "config-1", config_key: "next_legal_contracting_party",
  razao_social: "Next Teste Ltda.", nome_fantasia: "Next Teste", cpf_cnpj: "00.000.000/0000-00",
  endereco: "Rua da Contratada", numero: "10", cidade: "São Paulo", uf: "SP", cep: "00000-000",
  foro_padrao: "Comarca de São Paulo/SP", representante_nome: "Representante Teste",
};

const completeClient = {
  id: "client-1", tipo_pessoa: "pf", nome: "Cliente Teste", cpf: "000.000.000-00",
  rua: "Rua do Cliente", numero: "20", cidade: "Campinas", estado: "SP", cep: "00000-001",
  email: "cliente@example.test", arquivado: false,
};

const completeCatalog = {
  id: "catalog-1", nome_produto: "Plano Teste", tipo_contrato: "recorrencia",
  descricao_operacional: "Gestão de conteúdo digital cadastrada.", inclui: "Planejamento; Calendário editorial",
  qtd_videos: 2, qtd_cards: 4, tem_trafego: false, ajustes: "Conforme escopo aprovado.", arquivado: false,
};

const completeContract = {
  id: "contract-1", codigo_contrato: "CTR-2027-ABC12345", nome_contrato: "Serviços de Marketing",
  cliente_id: "client-1", produto_catalogo_id: "catalog-1", status_contrato: "ativo",
  data_inicio: "2027-01-10", data_fim: "2027-07-10", duracao_minima_meses: 6,
  valor_mensal: 2500, tipo_valor: "mensal", forma_pagamento: "pix",
  condicoes_pagamento: "Pagamento mensal no dia cadastrado.", dia_vencimento: 10,
  regra_renovacao: "mediante_novo_acordo", autorizacao_uso_portfolio: "nao_autorizado",
  regra_propriedade_intelectual: "licenca_uso", arquivado: false,
};

function setup(options: {
  role?: "admin" | "comercial" | "producao" | "leitura";
  status?: string;
  company?: any;
  client?: any;
  contract?: any;
  catalog?: any;
  auditFail?: boolean;
} = {}) {
  const role = options.role || "admin";
  const user = { id: "user-1", email: "admin@next.test", full_name: "Admin Teste", role: role === "admin" ? "admin" : "user" };
  const profile = {
    id: "access-1", user_id: user.id, email_normalizado: user.email,
    nome: "Admin Teste", status: options.status || "ativo", papel: role,
    modulos_habilitados: [...ROLE_MAX_MODULES[role]], categorias_responsabilidade: [], arquivado: false,
  };
  const seed: Record<string, any[]> = {
    UsuarioAcesso: [profile],
    AppConfig: options.company === null ? [] : [{ ...completeCompany, ...(options.company || {}) }],
    Cliente: [{ ...completeClient, ...(options.client || {}) }],
    Catalogo: [{ ...completeCatalog, ...(options.catalog || {}) }],
    Contrato: [{ ...completeContract, ...(options.contract || {}) }],
    ContratoDocumento: [], EventoSistema: [],
  };
  const stores = Object.fromEntries(Object.entries(seed).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]));
  const entities = Object.fromEntries(Object.entries(stores).map(([name, rows]: [string, any[]]) => [name, {
    list: async () => rows,
    filter: async (query: Record<string, unknown>) => rows.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value)),
    get: async (id: string) => rows.find((row) => row.id === id) || null,
    create: async (data: Record<string, unknown>) => {
      if (name === "EventoSistema" && options.auditFail) throw new Error("audit-private-error");
      const row = { id: `${name}-${rows.length + 1}`, ...structuredClone(data) };
      rows.push(row);
      return structuredClone(row);
    },
    update: async (id: string, patch: Record<string, unknown>) => {
      const row = rows.find((item) => item.id === id);
      if (!row) throw new Error("not-found");
      Object.assign(row, structuredClone(patch));
      return structuredClone(row);
    },
  }]));
  return {
    stores,
    deps: {
      createClient: () => ({ auth: { me: async () => user }, asServiceRole: { entities }, cleanup: () => undefined }),
      now: () => new Date("2027-01-10T12:00:00Z"),
      randomUUID: () => "12345678-1234-1234-1234-123456789abc",
    },
  };
}

function request(body: Record<string, unknown>) {
  return new Request("http://nextos.test/manageContractDocument", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, any> };
}

Deno.test("prévia PF usa somente dados estruturados e registra template versionado", async () => {
  const state = setup();
  const response = await result(await handleRequest(request({ operation: "preview", contractId: "contract-1" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.snapshot.template_version, "next_contract_v1");
  assertEquals(response.body.snapshot.contratante_snapshot.nome_legal, "Cliente Teste");
  assertEquals(response.body.snapshot.scope_snapshot.deliverables[0].description, "Planejamento");
  assertEquals(response.body.snapshot.financial_snapshot.valor, 2500);
  assertEquals(response.body.snapshot.status_documento, "rascunho");
  assert(response.body.snapshot.document_hash.length === 64);
});

Deno.test("prévia PJ preserva razão social e representante legal quando cadastrado", async () => {
  const state = setup({ client: {
    tipo_pessoa: "pj", nome: "Contato PJ", razao_social: "Cliente PJ Teste Ltda.", nome_fantasia: "Cliente PJ",
    cpf: "", cnpj: "00.000.000/0000-01", representante_legal_nome: "Representante PJ",
  } });
  const response = await result(await handleRequest(request({ operation: "preview", contractId: "contract-1" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.snapshot.contratante_snapshot.nome_legal, "Cliente PJ Teste Ltda.");
  assertEquals(response.body.snapshot.contratante_snapshot.cpf_cnpj, "00.000.000/0000-01");
  assertEquals(response.body.snapshot.contratante_snapshot.representante_legal_nome, "Representante PJ");
});

Deno.test("campos críticos ausentes bloqueiam geração e listam cada pendência", async () => {
  const state = setup({ company: { cpf_cnpj: "", endereco: "" }, client: { cpf: "", rua: "" }, contract: {
    forma_pagamento: "", condicoes_pagamento: "", valor_mensal: 0,
  }, catalog: { descricao_operacional: "", entrega_padrao: "", inclui: "", qtd_videos: 0, qtd_cards: 0 } });
  const response = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1" }), state.deps));
  assertEquals(response.status, 422);
  assertEquals(response.body.error, "Não é possível gerar o contrato ainda.");
  const missing = response.body.details.missingFields;
  assert(missing.includes("Contratada: CPF/CNPJ ausente"));
  assert(missing.includes("Contratante: CPF ausente"));
  assert(missing.includes("Contrato: forma de pagamento não definida"));
  assert(missing.includes("Contrato: condições de pagamento não definidas"));
  assert(missing.includes("Contrato: escopo/entregáveis não definidos"));
  assertEquals(state.stores.ContratoDocumento.length, 0);
  assert(state.stores.EventoSistema.some((event: any) => event.acao === "contract_generation_blocked"));
});

Deno.test("snapshot emitido não muda quando Cliente ou Catálogo mudam e nova emissão substitui a anterior", async () => {
  const state = setup();
  const issued = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1" }), state.deps));
  assertEquals(issued.status, 200);
  const firstId = issued.body.document.id;
  state.stores.Cliente[0].nome = "Nome Alterado";
  state.stores.Catalogo[0].inclui = "Entregável alterado";
  const old = await result(await handleRequest(request({ operation: "get_version", contractId: "contract-1", documentId: firstId }), state.deps));
  assertEquals(old.body.document.contratante_snapshot.nome_legal, "Cliente Teste");
  assertEquals(old.body.document.scope_snapshot.deliverables[0].description, "Planejamento");

  state.deps.now = () => new Date("2027-02-10T12:00:00Z");
  state.deps.randomUUID = () => "87654321-1234-1234-1234-123456789abc";
  const second = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1" }), state.deps));
  assertEquals(second.status, 200);
  assertEquals(state.stores.ContratoDocumento.find((item: any) => item.id === firstId).status_documento, "substituido");
  assertEquals(second.body.document.contratante_snapshot.nome_legal, "Nome Alterado");
  assert(second.body.document.document_hash !== old.body.document.document_hash);
});

Deno.test("COMERCIAL, PRODUCAO e perfil suspenso não acessam snapshot jurídico/financeiro", async () => {
  for (const options of [{ role: "comercial" }, { role: "producao" }, { role: "admin", status: "suspenso" }] as const) {
    const state = setup(options);
    const response = await result(await handleRequest(request({ operation: "preview", contractId: "contract-1" }), state.deps));
    assertEquals(response.status, 403);
    assertEquals(state.stores.ContratoDocumento.length, 0);
  }
});

Deno.test("ID de versão arbitrário precisa pertencer ao Contrato e ao Cliente reconsultados", async () => {
  const state = setup();
  state.stores.ContratoDocumento.push({
    id: "foreign-doc", contrato_id: "other-contract", cliente_id: "client-1", status_documento: "emitido",
  });
  const response = await result(await handleRequest(request({
    operation: "get_version", contractId: "contract-1", documentId: "foreign-doc",
  }), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "INVALID_DOCUMENT_RELATIONSHIP");
});

Deno.test("download audita metadados mínimos sem CPF, endereço ou conteúdo integral", async () => {
  const state = setup();
  const issued = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1" }), state.deps));
  const documentId = issued.body.document.id;
  const response = await result(await handleRequest(request({ operation: "record_download", contractId: "contract-1", documentId }), state.deps));
  assertEquals(response.status, 200);
  const event = state.stores.EventoSistema.find((item: any) => item.acao === "contract_pdf_downloaded");
  assert(event);
  assert(!/000\.000|Rua do Cliente|Cliente Teste|condi[cç][oõ]es/i.test(event.dados_posteriores));
  assertEquals(JSON.parse(event.dados_posteriores).document_version_id, documentId);
});

Deno.test("dados da contratada são editáveis somente por ADMIN e auditoria não grava valores", async () => {
  const admin = setup();
  const response = await result(await handleRequest(request({ operation: "update_company_settings", data: {
    razao_social: completeCompany.razao_social, nome_fantasia: completeCompany.nome_fantasia,
    cpf_cnpj: "11.111.111/1111-11", endereco: completeCompany.endereco, numero: completeCompany.numero,
    complemento: "", bairro: "", cidade: completeCompany.cidade, uf: completeCompany.uf, cep: completeCompany.cep,
    email: "", telefone: "", representante_nome: completeCompany.representante_nome,
    foro_padrao: completeCompany.foro_padrao, logo_url: "",
  } }), admin.deps));
  assertEquals(response.status, 200);
  const event = admin.stores.EventoSistema.find((item: any) => item.acao === "contract_company_settings_updated");
  assert(event);
  assert(!event.dados_posteriores.includes("11.111.111/1111-11"));

  const commercial = setup({ role: "comercial" });
  const denied = await result(await handleRequest(request({ operation: "update_company_settings", data: completeCompany }), commercial.deps));
  assertEquals(denied.status, 403);
});

Deno.test("falha de auditoria após emissão é sinalizada sem negar snapshot já criado", async () => {
  const state = setup({ auditFail: true });
  const response = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.auditRecorded, false);
  assert(response.body.warnings.length > 0);
  assertEquals(state.stores.ContratoDocumento.length, 1);
});
