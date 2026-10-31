import { handleRequest } from "../../base44/functions/manageContractDocument/handler.ts";
import { routeRequest } from "../../base44/functions/createClientDriveFolder/router.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";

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
  razao_social: "Next Teste Ltda.", nome_fantasia: "Next Teste", cpf_cnpj: "11.222.333/0001-81",
  endereco: "Rua da Contratada", numero: "10", cidade: "São Paulo", uf: "SP", cep: "01001-000",
  foro_padrao: "Comarca de São Paulo/SP", representante_nome: "Representante Teste",
};

const completeClient = {
  id: "client-1", tipo_pessoa: "pf", nome: "Cliente Teste", cpf: "123.456.789-09",
  rua: "Rua do Cliente", numero: "20", cidade: "Campinas", estado: "SP", cep: "13010-000",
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
  role?: "admin" | "comercial" | "producao" | "financeiro";
  status?: string;
  company?: any;
  client?: any;
  contract?: any;
  catalog?: any;
  auditFail?: boolean;
  auditFailures?: number;
} = {}) {
  const role = options.role || "admin";
  const user = { id: "user-1", email: "admin@next.test", full_name: "Admin Teste", role: role === "admin" ? "admin" : "user" };
  const profile = {
    id: "access-1", empresa_id: "empresa-teste", user_id: user.id, email_normalizado: user.email,
    nome: "Admin Teste", status: options.status || "ativo", papel: role,
    modulos_habilitados: [...ROLE_MAX_MODULES[role]], categorias_responsabilidade: [], arquivado: false,
  };
  const seed: Record<string, any[]> = {
    Empresa: [{ id: "empresa-teste", nome: "Empresa Teste", status: "ativa", plano: "business", limite_usuarios: 15, arquivado: false }],
    UsuarioAcesso: [profile],
    AppConfig: options.company === null ? [] : [{ empresa_id: "empresa-teste", ...completeCompany, ...(options.company || {}) }],
    Cliente: [{ empresa_id: "empresa-teste", ...completeClient, ...(options.client || {}) }],
    Catalogo: [{ empresa_id: "empresa-teste", ...completeCatalog, ...(options.catalog || {}) }],
    Contrato: [{ empresa_id: "empresa-teste", ...completeContract, ...(options.contract || {}) }],
    ContratoDocumento: [], EventoSistema: [],
  };
  const stores = Object.fromEntries(Object.entries(seed).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]));
  let auditFailuresRemaining = options.auditFailures ?? (options.auditFail ? Number.POSITIVE_INFINITY : 0);
  const entities = Object.fromEntries(Object.entries(stores).map(([name, rows]: [string, any[]]) => [name, {
    list: async () => rows,
    filter: async (query: Record<string, unknown>) => rows.filter((row) => Object.entries(query).every(([key, value]) => row[key] === value)),
    get: async (id: string) => rows.find((row) => row.id === id) || null,
    create: async (data: Record<string, unknown>) => {
      if (name === "EventoSistema" && auditFailuresRemaining > 0) {
        auditFailuresRemaining -= 1;
        throw new Error("audit-private-error");
      }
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

async function viaCompatibilityBridge(state: ReturnType<typeof setup>, body: Record<string, unknown>) {
  const routedRequest = new Request(
    "http://nextos.test/createClientDriveFolder?__nextos_function=manageContractDocument",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, __nextos_function: "manageContractDocument" }),
    },
  );
  return routeRequest(routedRequest, {
    createClientDriveFolder: async () => Response.json({ unexpected: "drive" }, { status: 500 }),
    manageContractDocument: (request) => handleRequest(request, state.deps),
    manageNextOSAccess: async () => Response.json({ unexpected: "access" }, { status: 500 }),
    nextosAuthorizedData: async () => Response.json({ unexpected: "data" }, { status: 500 }),
    nextosAI: async () => Response.json({ unexpected: "ai" }, { status: 500 }),
    syncInstagramPortfolio: async () => Response.json({ unexpected: "instagram" }, { status: 500 }),
  });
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
  assertEquals(response.body.snapshot.contratada_snapshot.logo_asset_snapshot, { strategy: "company_name_v1", label: "Next Teste" });
  assert(!("logo_url" in response.body.snapshot.contratada_snapshot));
});

Deno.test("prévia PJ preserva razão social e representante legal quando cadastrado", async () => {
  const state = setup({ client: {
    tipo_pessoa: "pj", nome: "Contato PJ", razao_social: "Cliente PJ Teste Ltda.", nome_fantasia: "Cliente PJ",
    cpf: "", cnpj: "11.444.777/0001-61", representante_legal_nome: "Representante PJ",
  } });
  const response = await result(await handleRequest(request({ operation: "preview", contractId: "contract-1" }), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.snapshot.contratante_snapshot.nome_legal, "Cliente PJ Teste Ltda.");
  assertEquals(response.body.snapshot.contratante_snapshot.cpf_cnpj, "11.444.777/0001-61");
  assertEquals(response.body.snapshot.contratante_snapshot.representante_legal_nome, "Representante PJ");
});

Deno.test("campos críticos ausentes bloqueiam geração e listam cada pendência", async () => {
  const state = setup({ company: { cpf_cnpj: "", endereco: "" }, client: { cpf: "", rua: "" }, contract: {
    forma_pagamento: "", condicoes_pagamento: "", valor_mensal: 0,
  }, catalog: { descricao_operacional: "", entrega_padrao: "", inclui: "", qtd_videos: 0, qtd_cards: 0 } });
  const response = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-missing-fields" }), state.deps));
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
  const issued = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-first-version" }), state.deps));
  assertEquals(issued.status, 200);
  const firstId = issued.body.document.id;
  state.stores.Cliente[0].nome = "Nome Alterado";
  state.stores.Catalogo[0].inclui = "Entregável alterado";
  const old = await result(await handleRequest(request({ operation: "get_version", contractId: "contract-1", documentId: firstId }), state.deps));
  assertEquals(old.body.document.contratante_snapshot.nome_legal, "Cliente Teste");
  assertEquals(old.body.document.scope_snapshot.deliverables[0].description, "Planejamento");

  state.deps.now = () => new Date("2027-02-10T12:00:00Z");
  state.deps.randomUUID = () => "87654321-1234-1234-1234-123456789abc";
  const second = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-second-version" }), state.deps));
  assertEquals(second.status, 200);
  assertEquals(state.stores.ContratoDocumento.find((item: any) => item.id === firstId).status_documento, "substituido");
  assertEquals(second.body.document.contratante_snapshot.nome_legal, "Nome Alterado");
  assert(second.body.document.document_hash !== old.body.document.document_hash);
});

Deno.test("COMERCIAL, PRODUCAO e perfil suspenso/revogado não acessam snapshot jurídico/financeiro", async () => {
  for (const options of [
    { role: "comercial" }, { role: "producao" },
    { role: "admin", status: "suspenso" }, { role: "admin", status: "revogado" },
  ] as const) {
    const state = setup(options);
    const response = await result(await handleRequest(request({ operation: "preview", contractId: "contract-1" }), state.deps));
    assertEquals(response.status, 403);
    assertEquals(state.stores.ContratoDocumento.length, 0);
  }
});

Deno.test("ID de versão arbitrário precisa pertencer ao Contrato reconsultado", async () => {
  const state = setup();
  state.stores.ContratoDocumento.push({
    id: "foreign-doc", empresa_id: "empresa-teste", contrato_id: "other-contract", cliente_id: "client-1", status_documento: "emitido",
  });
  const response = await result(await handleRequest(request({
    operation: "get_version", contractId: "contract-1", documentId: "foreign-doc",
  }), state.deps));
  assertEquals(response.status, 403);
  assertEquals(response.body.code, "INVALID_DOCUMENT_RELATIONSHIP");
});

Deno.test("download audita metadados mínimos sem CPF, endereço ou conteúdo integral", async () => {
  const state = setup();
  const issued = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-download" }), state.deps));
  const documentId = issued.body.document.id;
  const response = await result(await handleRequest(request({ operation: "record_download", contractId: "contract-1", documentId }), state.deps));
  assertEquals(response.status, 200);
  const event = state.stores.EventoSistema.find((item: any) => item.acao === "contract_pdf_downloaded");
  assert(event);
  assert(!/000\.000|Rua do Cliente|Cliente Teste|condi[cç][oõ]es/i.test(event.dados_posteriores));
  assertEquals(JSON.parse(event.dados_posteriores).document_version_id, documentId);
});

Deno.test("dados da contratada são editáveis somente por ADMIN e auditoria não grava valores", async () => {
  const admin = setup({ company: { logo_url: "https://assets.example.test/logo.png" } });
  const current = await result(await handleRequest(request({ operation: "get_company_settings" }), admin.deps));
  assertEquals(current.body.settings.logo_url, "https://assets.example.test/logo.png");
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

Deno.test("validação semântica bloqueia documentos e datas brasileiras inválidas", async () => {
  const cases = [
    [{ company: { cpf_cnpj: "11.111.111/1111-11" } }, "Contratada: CPF/CNPJ inválido"],
    [{ company: { cep: "123" } }, "Contratada: CEP inválido"],
    [{ company: { uf: "XX" } }, "Contratada: UF inválida"],
    [{ client: { cpf: "000.000.000-00" } }, "Contratante: CPF inválido"],
    [{ client: { cep: "999" } }, "Contratante: CEP inválido"],
    [{ client: { estado: "ZZ" } }, "Contratante: UF inválida"],
    [{ contract: { data_inicio: "2027-02-30" } }, "Contrato: data de início inválida"],
    [{ contract: { data_fim: "2026-12-31" } }, "Contrato: data de fim anterior à data de início"],
    [{ contract: { dia_vencimento: 32 } }, "Contrato: dia de vencimento inválido"],
    [{ contract: { numero_parcelas: 1.5 } }, "Contrato: número de parcelas inválido"],
    [{ contract: { tipo_valor: "estimado" } }, "Contrato: natureza do valor inválida"],
    [{ contract: { duracao_minima_meses: -1 } }, "Contrato: duração mínima inválida"],
    [{ contract: { valor_mensal: -1 } }, "Contrato: valor não definido"],
  ] as const;
  for (const [options, expected] of cases) {
    const state = setup(options);
    const response = await result(await handleRequest(request({ operation: "preview", contractId: "contract-1" }), state.deps));
    assertEquals(response.status, 422);
    assert(response.body.details.missingFields.includes(expected), expected);
  }

  const pj = setup({ client: { tipo_pessoa: "pj", cpf: "", cnpj: "12.345.678/0001-00", razao_social: "PJ Teste" } });
  const pjResponse = await result(await handleRequest(request({ operation: "preview", contractId: "contract-1" }), pj.deps));
  assert(pjResponse.body.details.missingFields.includes("Contratante: CNPJ inválido"));
});

Deno.test("leitura histórica usa o vínculo imutável com o contrato, mesmo se o cliente atual divergir", async () => {
  const state = setup();
  const issued = await result(await handleRequest(request({
    operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-historical-client",
  }), state.deps));
  state.stores.Contrato[0].cliente_id = "client-2";
  const historical = await result(await handleRequest(request({
    operation: "get_version", contractId: "contract-1", documentId: issued.body.document.id,
  }), state.deps));
  assertEquals(historical.status, 200);
  assertEquals(historical.body.document.cliente_id, "client-1");
});

Deno.test("COMERCIAL lista, abre e registra download, mas não gera prévia nem emite", async () => {
  const state = setup();
  const issued = await result(await handleRequest(request({
    operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-reading-role",
  }), state.deps));
  state.stores.UsuarioAcesso[0].papel = "comercial";
  state.stores.UsuarioAcesso[0].modulos_habilitados = [...ROLE_MAX_MODULES.comercial];
  for (const body of [
    { operation: "list_versions", contractId: "contract-1" },
    { operation: "get_version", contractId: "contract-1", documentId: issued.body.document.id },
    { operation: "record_download", contractId: "contract-1", documentId: issued.body.document.id },
  ]) {
    assertEquals((await result(await handleRequest(request(body), state.deps))).status, 200);
  }
  assertEquals((await result(await handleRequest(request({ operation: "preview", contractId: "contract-1" }), state.deps))).status, 403);
  assertEquals((await result(await handleRequest(request({
    operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-reading-denied",
  }), state.deps))).status, 403);
});

Deno.test("integridade inválida é marcada na lista e bloqueia abertura ou download", async () => {
  const state = setup();
  const issued = await result(await handleRequest(request({
    operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-integrity",
  }), state.deps));
  const document = state.stores.ContratoDocumento[0];
  document.financial_snapshot.valor = 1;
  const list = await result(await handleRequest(request({ operation: "list_versions", contractId: "contract-1" }), state.deps));
  assertEquals(list.body.documents[0].integrity_status, "divergent");
  const opened = await result(await handleRequest(request({
    operation: "get_version", contractId: "contract-1", documentId: issued.body.document.id,
  }), state.deps));
  assertEquals(opened.status, 200);
  assertEquals(opened.body.integrity_status, "divergent");
  assert(opened.body.warnings.some((warning: string) => warning.includes("divergência")));

  const download = await result(await handleRequest(request({
    operation: "record_download", contractId: "contract-1", documentId: issued.body.document.id,
  }), state.deps));
  assertEquals(download.status, 409);
  assertEquals(download.body.code, "DOCUMENT_INTEGRITY_DIVERGENT");
});

Deno.test("mesma chave de emissão é idempotente, concorrente e reconciliável", async () => {
  const state = setup({ auditFailures: 1 });
  const body = { operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-retry-same-version" };
  const pending = await result(await handleRequest(request(body), state.deps));
  assertEquals(pending.status, 202);
  const completed = await result(await handleRequest(request(body), state.deps));
  assertEquals(completed.status, 200);
  assertEquals(completed.body.emissionCompleted, true);
  assertEquals(state.stores.ContratoDocumento.length, 1);
  assertEquals(state.stores.EventoSistema.filter((event: any) => event.registro_id === completed.body.document.id).length, 2);

  const concurrent = setup();
  const concurrentBody = { operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-concurrent-same" };
  const responses = await Promise.all([
    handleRequest(request(concurrentBody), concurrent.deps),
    handleRequest(request(concurrentBody), concurrent.deps),
  ]);
  assertEquals(responses.map((response) => response.status), [200, 200]);
  assertEquals(concurrent.stores.ContratoDocumento.length, 1);

  await handleRequest(request({ ...concurrentBody, idempotencyKey: "attempt-deliberate-new" }), concurrent.deps);
  assertEquals(concurrent.stores.ContratoDocumento.length, 2);
});

Deno.test("duplicidade persistida da mesma tentativa falha fechada", async () => {
  const state = setup();
  const body = { operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-duplicate-detected" };
  const first = await result(await handleRequest(request(body), state.deps));
  state.stores.ContratoDocumento.push({ ...structuredClone(first.body.document), id: "duplicate-document" });
  const duplicate = await result(await handleRequest(request(body), state.deps));
  assertEquals(duplicate.status, 409);
  assertEquals(duplicate.body.code, "DUPLICATE_DOCUMENT_VERSION");
});

Deno.test("falha de auditoria após emissão é sinalizada sem negar snapshot já criado", async () => {
  const state = setup({ auditFail: true });
  const response = await result(await handleRequest(request({ operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-audit-failure" }), state.deps));
  assertEquals(response.status, 202);
  assertEquals(response.body.auditRecorded, false);
  assertEquals(response.body.retryRequired, true);
  assert(response.body.warnings.length > 0);
  assertEquals(state.stores.ContratoDocumento.length, 1);
  assertEquals(state.stores.ContratoDocumento[0].status_documento, "rascunho");
});

Deno.test("bridge preserva preview, emissão, histórico, versão, download, nova versão e hash nominais", async () => {
  const nominal = setup();
  const bridged = setup();
  const previewBody = { operation: "preview", contractId: "contract-1" };
  const nominalPreview = await result(await handleRequest(request(previewBody), nominal.deps));
  const bridgePreview = await result(await viaCompatibilityBridge(bridged, previewBody));
  assertEquals(bridgePreview.status, 200);
  assertEquals(bridgePreview.body.snapshot, nominalPreview.body.snapshot);

  const issueBody = {
    operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-bridge-equivalence",
  };
  const nominalIssue = await result(await handleRequest(request(issueBody), nominal.deps));
  const bridgeIssue = await result(await viaCompatibilityBridge(bridged, issueBody));
  assertEquals(bridgeIssue.status, 200);
  assertEquals(bridgeIssue.body.document, nominalIssue.body.document);
  assertEquals(bridgeIssue.body.document.document_hash.length, 64);

  const documentId = bridgeIssue.body.document.id;
  const listed = await result(await viaCompatibilityBridge(bridged, {
    operation: "list_versions", contractId: "contract-1",
  }));
  assertEquals(listed.status, 200);
  assertEquals(listed.body.documents[0].document_hash, bridgeIssue.body.document.document_hash);

  const obtained = await result(await viaCompatibilityBridge(bridged, {
    operation: "get_version", contractId: "contract-1", documentId,
  }));
  assertEquals(obtained.status, 200);
  assertEquals(obtained.body.document, bridgeIssue.body.document);

  const downloaded = await result(await viaCompatibilityBridge(bridged, {
    operation: "record_download", contractId: "contract-1", documentId,
  }));
  assertEquals(downloaded.status, 200);
  assert(bridged.stores.EventoSistema.some((event: any) => event.acao === "contract_pdf_downloaded"));

  bridged.deps.now = () => new Date("2027-02-10T12:00:00Z");
  const newVersion = await result(await viaCompatibilityBridge(bridged, {
    operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-bridge-new-version",
  }));
  assertEquals(newVersion.status, 200);
  assertEquals(bridged.stores.ContratoDocumento.length, 2);
  assertEquals(bridged.stores.ContratoDocumento.find((item: any) => item.id === documentId).status_documento, "substituido");
});

Deno.test("bridge preserva operações de configuração e não expõe valores na auditoria", async () => {
  const state = setup();
  const current = await result(await viaCompatibilityBridge(state, { operation: "get_company_settings" }));
  assertEquals(current.status, 200);
  assertEquals(current.body.settings.razao_social, completeCompany.razao_social);

  const updated = await result(await viaCompatibilityBridge(state, {
    operation: "update_company_settings",
    data: {
      razao_social: "Empresa Compatível Teste", nome_fantasia: completeCompany.nome_fantasia,
      cpf_cnpj: completeCompany.cpf_cnpj, endereco: completeCompany.endereco, numero: completeCompany.numero,
      cidade: completeCompany.cidade, uf: completeCompany.uf, cep: completeCompany.cep,
      foro_padrao: completeCompany.foro_padrao, representante_nome: completeCompany.representante_nome,
    },
  }));
  assertEquals(updated.status, 200);
  assertEquals(updated.body.settings.razao_social, "Empresa Compatível Teste");
  const audit = state.stores.EventoSistema.find((event: any) => event.acao === "contract_company_settings_updated");
  assert(audit);
  assert(!audit.dados_posteriores.includes("Empresa Compatível Teste"));
});

Deno.test("bridge falha fechada para IDs arbitrários, PRODUCAO, FINANCEIRO e acesso inativo", async () => {
  const missingContract = setup();
  const missing = await result(await viaCompatibilityBridge(missingContract, {
    operation: "preview", contractId: "contract-arbitrario",
  }));
  assertEquals(missing.status, 404);
  assertEquals(missing.body.code, "CONTRACT_NOT_FOUND");

  const foreignDocument = setup();
  foreignDocument.stores.ContratoDocumento.push({
    id: "document-arbitrario", empresa_id: "empresa-teste", contrato_id: "outro-contrato", status_documento: "emitido",
  });
  const deniedDocument = await result(await viaCompatibilityBridge(foreignDocument, {
    operation: "get_version", contractId: "contract-1", documentId: "document-arbitrario",
  }));
  assertEquals(deniedDocument.status, 403);
  assertEquals(deniedDocument.body.code, "INVALID_DOCUMENT_RELATIONSHIP");

  const production = setup({ role: "producao" });
  assertEquals((await result(await viaCompatibilityBridge(production, {
    operation: "list_versions", contractId: "contract-1",
  }))).status, 403);

  const finance = setup({ role: "financeiro" });
  assertEquals((await result(await viaCompatibilityBridge(finance, {
    operation: "list_versions", contractId: "contract-1",
  }))).status, 403);
  assertEquals((await result(await viaCompatibilityBridge(finance, {
    operation: "preview", contractId: "contract-1",
  }))).status, 403);

  for (const status of ["suspenso", "revogado"]) {
    const inactive = setup({ status });
    assertEquals((await result(await viaCompatibilityBridge(inactive, {
      operation: "preview", contractId: "contract-1",
    }))).status, 403);
  }
});

Deno.test("bridge mantém validação amigável de contrato e pagamento incompletos", async () => {
  const state = setup({ contract: {
    tipo_valor: "", forma_pagamento: "", condicoes_pagamento: "", numero_parcelas: 0,
  } });
  const response = await result(await viaCompatibilityBridge(state, {
    operation: "issue", contractId: "contract-1", idempotencyKey: "attempt-bridge-incomplete",
  }));
  assertEquals(response.status, 422);
  assertEquals(response.body.error, "Não é possível gerar o contrato ainda.");
  assert(response.body.details.missingFields.includes("Contrato: natureza do valor não definida"));
  assert(response.body.details.missingFields.includes("Contrato: forma de pagamento não definida"));
  assert(response.body.details.missingFields.includes("Contrato: condições de pagamento não definidas"));
  assertEquals(state.stores.ContratoDocumento.length, 0);
});
