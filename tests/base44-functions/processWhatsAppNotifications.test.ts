import { eventNotification, handleRequest, portalRecordingReminderStage, taskNotification } from "../../base44/functions/processWhatsAppNotifications/handler.ts";
import { formatNotificationBatch, sendNotificationBatch } from "../../base44/shared/whatsapp-notification-delivery.ts";
import { encryptWhatsAppToken } from "../../base44/shared/whatsapp-uazapi.ts";

function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function eq(actual: unknown, expected: unknown, message = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function memoryEntity(rows: any[]) {
  return {
    rows,
    async filter(query: Record<string, unknown>) {
      return rows.filter((row) => Object.entries(query || {}).every(([key, value]) => row?.[key] === value));
    },
    async create(payload: any) {
      const row = { id: payload.id || `id-${rows.length + 1}`, ...payload };
      rows.push(row);
      return row;
    },
    async update(id: string, patch: any) {
      const row = rows.find((item) => item.id === id);
      if (!row) throw new Error("not found");
      Object.assign(row, patch);
      return row;
    },
    async get(id: string) {
      const row = rows.find((item) => item.id === id);
      if (!row) throw new Error("not found");
      return row;
    },
  };
}

Deno.test("espelha Central e Portal no WhatsApp sem duplicar notificações", async () => {
  const empresaId = "tenant-1";
  const tokenSecret = "test-whatsapp-secret";
  const encrypted = await encryptWhatsAppToken("instance-token", tokenSecret);
  const now = new Date("2026-10-29T18:00:00.000Z");

  const deliveries: any[] = [];
  const sentMessages: any[] = [];
  const entities: Record<string, any> = {
    Empresa: memoryEntity([{ id: empresaId, nome: "Empresa Teste", status: "ativa", plano: "business", arquivado: false }]),
    WhatsAppConnection: memoryEntity([{
      id: "wa-1",
      empresa_id: empresaId,
      status: "connected",
      arquivado: false,
      primary: true,
      notificacoes_habilitadas: true,
      server_url: "https://uazapi.test",
      token_ciphertext: encrypted.ciphertext,
      token_iv: encrypted.iv,
    }]),
    WhatsAppNotificationDelivery: memoryEntity(deliveries),
    UsuarioAcesso: memoryEntity([{
      id: "admin-1",
      user_id: "user-1",
      empresa_id: empresaId,
      status: "ativo",
      arquivado: false,
      papel: "admin",
      whatsapp_supervisor_geral: true,
      whatsapp_numero_autorizado: "559891733625",
      whatsapp_notificacoes_habilitadas: true,
      whatsapp_notificacoes_tipos: ["tarefas", "agenda", "aprovacoes", "entregaveis", "financeiro", "contratos", "ciclos"],
      modulos_habilitados: ["tarefas", "pecas", "roteiros_ia", "contratos", "financeiro"],
    }]),
    Cliente: memoryEntity([{
      id: "client-1",
      empresa_id: empresaId,
      status: "ativo",
      arquivado: false,
      nome: "Cliente Teste",
      nome_fantasia: "Cliente Teste",
      telefone_whatsapp: "98999990000",
    }]),
    CicloMensal: memoryEntity([{
      id: "cycle-1",
      empresa_id: empresaId,
      cliente_id: "client-1",
      contrato_id: "contract-1",
      mes_referencia: "2026-10",
      prazo_do_mes: "2026-11-18",
      nome_ciclo: "Ciclo outubro de 2026 - Cliente Teste",
      status_do_ciclo: "em_andamento",
      arquivado: false,
    }]),
    Contrato: memoryEntity([{
      id: "contract-1",
      empresa_id: empresaId,
      cliente_id: "client-1",
      data_inicio: "2026-10-19",
      data_fim: "2027-01-18",
      duracao_minima_meses: 3,
      status_contrato: "ativo",
      arquivado: false,
    }]),
    PecaConteudo: memoryEntity([{
      id: "piece-1",
      empresa_id: empresaId,
      cliente_id: "client-1",
      ciclo_mensal_id: "cycle-1",
      nome_peca: "Vídeo campanha",
      tipo_de_peca: "reels",
      status_da_peca: "aguardando_aprovacao",
      status_recalculado_em: "2026-10-29T17:55:00.000Z",
      arquivado: false,
    }]),
    RoteiroGeracao: memoryEntity([{
      id: "script-1",
      empresa_id: empresaId,
      cliente_id: "client-1",
      ciclo_mensal_id: "cycle-1",
      aprovacao_cliente_status: "aprovado",
      gerado_em: "2026-10-29T16:00:00.000Z",
    }]),
    Agenda: memoryEntity([]),
    Tarefa: memoryEntity([]),
    Financeiro: memoryEntity([{
      id: "fin-1",
      empresa_id: empresaId,
      cliente_id: "client-1",
      contrato_id: "contract-1",
      natureza: "conta_receber",
      registro_financeiro: "CTR-TESTE | mensalidade 01/06 • recebimento 01/02",
      data_vencimento: "2026-10-28",
      total_previsto: 195,
      saldo_aberto: 195,
      status_pagamento: "atrasado",
      saude_financeira: "inadimplente",
      arquivado: false,
      updated_date: "2026-10-29T12:00:00.000Z",
    }]),
    EventoSistema: memoryEntity([
      {
        id: "evt-approve",
        empresa_id: empresaId,
        entidade: "RoteiroGeracao",
        registro_id: "script-1",
        acao: "update",
        comando: "client_portal_approve_script",
        dados_posteriores: JSON.stringify({ ciclo_mensal_id: "cycle-1", cliente_id: "client-1", item_title: "Roteiros outubro" }),
        data_evento: "2026-10-29T17:50:00.000Z",
      },
      {
        id: "evt-change",
        empresa_id: empresaId,
        entidade: "RoteiroGeracao",
        registro_id: "script-1",
        acao: "update",
        comando: "client_portal_request_script_changes",
        dados_posteriores: JSON.stringify({ ciclo_mensal_id: "cycle-1", cliente_id: "client-1", comentario: "Trocar o CTA final." }),
        data_evento: "2026-10-29T17:52:00.000Z",
      },
    ]),
    ContratoDocumento: memoryEntity([]),
    ContratoAceiteEletronico: memoryEntity([]),
    CycleShare: memoryEntity([{
      id: "share-1",
      empresa_id: empresaId,
      client_id: "client-1",
      cycle_id: "cycle-1",
      token: "portal-token",
      enabled: true,
      created_at: "2026-10-01T10:00:00.000Z",
    }]),
    ClientPortalCredential: memoryEntity([{
      id: "credential-1",
      empresa_id: empresaId,
      cliente_id: "client-1",
      pin_hash: "already-configured",
      pin_updated_at: "2026-10-01T10:00:00.000Z",
    }]),
  };

  const createClient = () => ({
    auth: { me: async () => ({ id: "automation-admin", role: "admin" }) },
    asServiceRole: { entities },
    cleanup() {},
  });

  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.endsWith("/send/text")) throw new Error(`unexpected url: ${url}`);
    const body = JSON.parse(String(init?.body || "{}"));
    sentMessages.push(body);
    return Response.json({ messageid: `msg-${sentMessages.length}` });
  };

  const request = () => new Request("https://next.test/api/functions/processWhatsAppNotifications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "scheduled_notification_mirror" }),
  });

  const deps = {
    createClient,
    envGet: (name: string) => name === "NEXTOS_WHATSAPP_TOKEN_KEY" ? tokenSecret : name === "NEXTOS_PUBLIC_ORIGIN" ? "https://nextflowss.com" : undefined,
    fetchImpl: fetchImpl as typeof fetch,
    now: () => now,
  };

  const first = await handleRequest(request(), deps);
  const firstBody = await first.json();
  eq(first.status, 200);
  assert(firstBody.internalSent >= 3, "admin deveria receber aprovação, ajuste e cobrança");
  assert(firstBody.portalSent >= 2, "cliente deveria receber vídeo e cobrança");
  eq(sentMessages.length, firstBody.internalSent + firstBody.portalSent, "cada atualização deve sair em uma mensagem própria");
  assert(sentMessages.every((item) => item.linkPreview === false), "notificações automáticas devem sair sem prévia de link");

  const adminMessages = sentMessages
    .filter((item) => item.number === "559891733625")
    .map((item) => String(item.text || ""));
  const adminMessage = adminMessages.join("\n");
  assert(adminMessages.every((message) => !message.includes("Lembrete automático")));
  assert(adminMessages.every((message) => !message.includes("Central de notificações")));
  assert(adminMessages.some((message) => message.includes("✅ *Aprovação*")));
  assert(adminMessages.some((message) => message.includes("🔄 *Ajuste*")));
  assert(adminMessages.some((message) => message.includes("💰 *Financeiro*")));
  assert(adminMessage.includes("*Cliente aprovou o roteiro*"));
  assert(adminMessage.includes("*Cliente solicitou ajuste no roteiro*"));
  assert(adminMessage.includes("Cliente: Cliente Teste"));
  assert(!adminMessage.includes("Período:"), "notificacoes internas nao devem repetir prazo do ciclo");
  assert(!adminMessage.includes("Ciclo: Ciclo outubro"));
  assert(adminMessage.includes("*Cobrança em atraso*"));
  assert(adminMessages.every((message) => message.includes("🔗 *Abrir Next OS*")));

  const clientMessages = sentMessages
    .filter((item) => item.number === "5598999990000")
    .map((item) => String(item.text || ""));
  const clientMessage = clientMessages.join("\n");
  assert(clientMessages.every((message) => message.includes("Empresa: Cliente Teste")));
  assert(clientMessages.some((message) => message.includes("⏳ *Aprovação*")));
  assert(clientMessages.some((message) => message.includes("💰 *Cobrança*")));
  assert(clientMessages.every((message) => !message.includes("1 nova atualização")));
  assert(clientMessage.includes("*Novo vídeo disponível para aprovação*"));
  assert(!clientMessage.includes("Período:"), "notificacoes do cliente nao devem repetir prazo do ciclo");
  assert(clientMessage.includes("Vídeo: Vídeo campanha"));
  assert(clientMessage.includes("Aguardando aprovação"));
  assert(!clientMessage.includes("Ciclo:"));
  assert(clientMessage.includes("*Cobrança em atraso*"));
  assert(clientMessage.includes("mensalidade 01/06 • recebimento 01/02"));
  assert(clientMessage.includes("em aberto R$ 195,00"));
  assert(clientMessage.includes("vencimento 28/10"));
  assert(!clientMessage.includes("CTR-TESTE"));
  assert(clientMessages.every((message) => message.includes("https://nextflowss.com/portal?c=cycle-1")));

  const deliveriesAfterFirst = deliveries.filter((item) => item.status === "sent").length;
  assert(deliveriesAfterFirst >= 5);

  const second = await handleRequest(request(), deps);
  const secondBody = await second.json();
  eq(second.status, 200);
  eq(secondBody.internalSent, 0);
  eq(secondBody.portalSent, 0);
  eq(sentMessages.length, firstBody.internalSent + firstBody.portalSent, "segunda execução não pode duplicar mensagens");
});


Deno.test("primeira notificação do Portal cria acesso e envia link + PIN automaticamente", async () => {
  const empresaId = "tenant-pin";
  const tokenSecret = "test-whatsapp-secret-pin";
  const portalSecret = "test-portal-secret";
  const encrypted = await encryptWhatsAppToken("instance-token-pin", tokenSecret);
  const now = new Date("2026-10-29T18:00:00.000Z");

  const deliveries: any[] = [];
  const shares: any[] = [];
  const credentials: any[] = [];
  const sentMessages: any[] = [];
  const entities: Record<string, any> = {
    Empresa: memoryEntity([{ id: empresaId, nome: "Empresa Teste", status: "ativa", plano: "business", arquivado: false }]),
    WhatsAppConnection: memoryEntity([{
      id: "wa-pin",
      empresa_id: empresaId,
      status: "connected",
      arquivado: false,
      primary: true,
      notificacoes_habilitadas: true,
      server_url: "https://uazapi.test",
      token_ciphertext: encrypted.ciphertext,
      token_iv: encrypted.iv,
    }]),
    WhatsAppNotificationDelivery: memoryEntity(deliveries),
    UsuarioAcesso: memoryEntity([]),
    Cliente: memoryEntity([{
      id: "client-pin",
      empresa_id: empresaId,
      status: "ativo",
      arquivado: false,
      nome: "Cliente Primeiro Acesso",
      telefone_whatsapp: "98988887777",
    }]),
    CicloMensal: memoryEntity([{
      id: "cycle-pin",
      empresa_id: empresaId,
      cliente_id: "client-pin",
      contrato_id: "contract-pin",
      mes_referencia: "2026-10",
      prazo_do_mes: "2026-11-18",
      nome_ciclo: "Ciclo outubro de 2026 - Cliente Primeiro Acesso",
      status_do_ciclo: "em_andamento",
      arquivado: false,
    }]),
    Contrato: memoryEntity([{
      id: "contract-pin",
      empresa_id: empresaId,
      cliente_id: "client-pin",
      data_inicio: "2026-10-19",
      data_fim: "2027-01-18",
      duracao_minima_meses: 3,
      status_contrato: "ativo",
      arquivado: false,
    }]),
    PecaConteudo: memoryEntity([{
      id: "piece-pin",
      empresa_id: empresaId,
      cliente_id: "client-pin",
      ciclo_mensal_id: "cycle-pin",
      nome_peca: "Vídeo de estreia",
      tipo_de_peca: "reels",
      status_da_peca: "aguardando_aprovacao",
      status_recalculado_em: "2026-10-29T17:58:00.000Z",
      arquivado: false,
    }]),
    RoteiroGeracao: memoryEntity([]),
    Agenda: memoryEntity([]),
    Tarefa: memoryEntity([]),
    Financeiro: memoryEntity([]),
    EventoSistema: memoryEntity([]),
    ContratoDocumento: memoryEntity([]),
    ContratoAceiteEletronico: memoryEntity([]),
    CycleShare: memoryEntity(shares),
    ClientPortalCredential: memoryEntity(credentials),
  };

  const createClient = () => ({
    auth: { me: async () => ({ id: "automation-admin", role: "admin" }) },
    asServiceRole: { entities },
    cleanup() {},
  });
  const fetchImpl = async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || "{}"));
    sentMessages.push(body);
    return Response.json({ messageid: "msg-pin" });
  };
  const request = new Request("https://next.test/api/functions/processWhatsAppNotifications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "scheduled_notification_mirror" }),
  });
  const response = await handleRequest(request, {
    createClient,
    envGet: (name: string) => {
      if (name === "NEXTOS_WHATSAPP_TOKEN_KEY") return tokenSecret;
      if (name === "NEXTOS_PORTAL_PIN_KEY") return portalSecret;
      if (name === "NEXTOS_PUBLIC_ORIGIN") return "https://nextflowss.com";
      return undefined;
    },
    fetchImpl: fetchImpl as typeof fetch,
    now: () => now,
  });
  const body = await response.json();

  eq(response.status, 200);
  eq(body.portalSent, 1);
  eq(shares.length, 1);
  eq(credentials.length, 1);
  assert(credentials[0].pin_hash && !/^\d{4}$/.test(credentials[0].pin_hash), "PIN deve ficar armazenado apenas como hash");
  eq(sentMessages.length, 1);
  const text = String(sentMessages[0].text || "");
  assert(text.includes("🔐 *Acesso ao portal*"));
  assert(text.includes("Empresa: Cliente Primeiro Acesso"));
  assert(text.includes("*PIN de acesso*"));
  assert(/\n\d{4}\n/.test(text), "mensagem deve conter PIN de quatro dígitos no primeiro envio");
  assert(text.includes("https://nextflowss.com/portal?c=cycle-pin"));
  assert(text.includes("*Novo vídeo disponível para aprovação*"));
  assert(!text.includes("Período:"), "o primeiro aviso do portal deve mostrar o video, sem prazo do ciclo");
  assert(text.includes("Vídeo: Vídeo de estreia"));
  assert(!text.includes("Ciclo:"));
});



Deno.test("não envia notificações nem Portal para o próprio número conectado", async () => {
  const empresaId = "tenant-self-block";
  const tokenSecret = "test-whatsapp-self-block";
  const connectedPhone = "559891733625";
  const encrypted = await encryptWhatsAppToken("instance-token-self", tokenSecret);
  const now = new Date("2026-10-29T18:00:00.000Z");
  let fetchCalls = 0;

  const entities: Record<string, any> = {
    Empresa: memoryEntity([{ id: empresaId, nome: "Empresa Teste", status: "ativa", plano: "business", arquivado: false }]),
    WhatsAppConnection: memoryEntity([{
      id: "wa-self",
      empresa_id: empresaId,
      status: "connected",
      arquivado: false,
      primary: true,
      notificacoes_habilitadas: true,
      numero_conectado: connectedPhone,
      server_url: "https://uazapi.test",
      token_ciphertext: encrypted.ciphertext,
      token_iv: encrypted.iv,
    }]),
    WhatsAppNotificationDelivery: memoryEntity([]),
    UsuarioAcesso: memoryEntity([{
      id: "admin-self",
      user_id: "user-self",
      empresa_id: empresaId,
      status: "ativo",
      arquivado: false,
      papel: "admin",
      whatsapp_supervisor_geral: true,
      whatsapp_numero_autorizado: connectedPhone,
      whatsapp_notificacoes_habilitadas: true,
      whatsapp_notificacoes_tipos: ["tarefas", "agenda", "aprovacoes", "entregaveis", "financeiro", "contratos", "ciclos"],
      modulos_habilitados: ["financeiro", "pecas", "tarefas"],
    }]),
    Cliente: memoryEntity([{
      id: "client-self",
      empresa_id: empresaId,
      status: "ativo",
      arquivado: false,
      nome: "Cliente Self",
      telefone_whatsapp: connectedPhone,
    }]),
    CicloMensal: memoryEntity([{
      id: "cycle-self",
      empresa_id: empresaId,
      cliente_id: "client-self",
      contrato_id: "contract-self",
      mes_referencia: "2026-10",
      status_do_ciclo: "em_andamento",
      arquivado: false,
    }]),
    PecaConteudo: memoryEntity([{
      id: "piece-self",
      empresa_id: empresaId,
      cliente_id: "client-self",
      ciclo_mensal_id: "cycle-self",
      nome_peca: "Vídeo self",
      tipo_de_peca: "reels",
      status_da_peca: "aguardando_aprovacao",
      status_recalculado_em: "2026-10-29T17:55:00.000Z",
      arquivado: false,
    }]),
    RoteiroGeracao: memoryEntity([]),
    Agenda: memoryEntity([]),
    Tarefa: memoryEntity([]),
    Financeiro: memoryEntity([{
      id: "fin-self",
      empresa_id: empresaId,
      cliente_id: "client-self",
      contrato_id: "contract-self",
      natureza: "conta_receber",
      registro_financeiro: "Mensalidade self",
      data_vencimento: "2026-10-28",
      status_pagamento: "atrasado",
      saude_financeira: "inadimplente",
      arquivado: false,
      updated_date: "2026-10-29T12:00:00.000Z",
    }]),
    EventoSistema: memoryEntity([]),
    ContratoDocumento: memoryEntity([]),
    ContratoAceiteEletronico: memoryEntity([]),
    CycleShare: memoryEntity([{
      id: "share-self",
      empresa_id: empresaId,
      client_id: "client-self",
      cycle_id: "cycle-self",
      token: "portal-self",
      enabled: true,
      created_at: "2026-10-01T10:00:00.000Z",
    }]),
    ClientPortalCredential: memoryEntity([{
      id: "credential-self",
      empresa_id: empresaId,
      cliente_id: "client-self",
      pin_hash: "configured",
      pin_updated_at: "2026-10-01T10:00:00.000Z",
    }]),
  };

  const response = await handleRequest(new Request("https://next.test/api/functions/processWhatsAppNotifications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "scheduled_notification_mirror" }),
  }), {
    createClient: () => ({
      auth: { me: async () => ({ id: "automation-admin", role: "admin" }) },
      asServiceRole: { entities },
      cleanup() {},
    }),
    envGet: (name: string) => name === "NEXTOS_WHATSAPP_TOKEN_KEY"
      ? tokenSecret
      : name === "NEXTOS_PUBLIC_ORIGIN"
        ? "https://nextflowss.com"
        : undefined,
    fetchImpl: (async () => {
      fetchCalls += 1;
      throw new Error("não deve enviar para o próprio número conectado");
    }) as typeof fetch,
    now: () => now,
  });
  const body = await response.json();

  eq(response.status, 200);
  eq(body.internalSent, 0);
  eq(body.portalSent, 0);
  eq(fetchCalls, 0);
});

Deno.test("respeita preferências e envia nova tarefa somente ao responsável habilitado", async () => {
  const empresaId = "tenant-task-pref";
  const tokenSecret = "test-whatsapp-task-pref";
  const encrypted = await encryptWhatsAppToken("instance-token-task", tokenSecret);
  const now = new Date("2026-10-29T18:00:00.000Z");
  const sentMessages: any[] = [];
  const entities: Record<string, any> = {
    Empresa: memoryEntity([{ id: empresaId, nome: "Empresa Teste", status: "ativa", plano: "business", arquivado: false }]),
    WhatsAppConnection: memoryEntity([{
      id: "wa-task", empresa_id: empresaId, status: "connected", arquivado: false, primary: true,
      notificacoes_habilitadas: true, numero_conectado: "5598000000000", server_url: "https://uazapi.test",
      token_ciphertext: encrypted.ciphertext, token_iv: encrypted.iv,
    }]),
    WhatsAppNotificationDelivery: memoryEntity([]),
    UsuarioAcesso: memoryEntity([
      {
        id: "editor-1", user_id: "editor-user", empresa_id: empresaId, status: "ativo", arquivado: false,
        papel: "producao", whatsapp_numero_autorizado: "5598991111111",
        whatsapp_notificacoes_habilitadas: true, whatsapp_notificacoes_tipos: ["tarefas"],
        modulos_habilitados: ["tarefas", "pecas"],
      },
      {
        id: "editor-2", user_id: "editor-user-2", empresa_id: empresaId, status: "ativo", arquivado: false,
        papel: "producao", whatsapp_numero_autorizado: "5598992222222",
        whatsapp_notificacoes_habilitadas: true, whatsapp_notificacoes_tipos: ["agenda"],
        modulos_habilitados: ["tarefas", "pecas"],
      },
    ]),
    Cliente: memoryEntity([{ id: "client-task", empresa_id: empresaId, status: "ativo", arquivado: false, nome: "Cliente Task", telefone_whatsapp: "" }]),
    CicloMensal: memoryEntity([{
      id: "cycle-task", empresa_id: empresaId, cliente_id: "client-task", nome_ciclo: "OUT/26",
      status_do_ciclo: "em_andamento", responsavel_id: "editor-1", responsaveis_ids: ["editor-1"], arquivado: false,
    }]),
    PecaConteudo: memoryEntity([]),
    RoteiroGeracao: memoryEntity([]),
    Agenda: memoryEntity([]),
    Tarefa: memoryEntity([{
      id: "task-new", empresa_id: empresaId, cliente_id: "client-task", ciclo_mensal_id: "cycle-task",
      titulo: "Editar Reel 01", tipo: "edicao", responsavel_id: "editor-1", responsaveis_ids: ["editor-1"],
      prazo: "2026-10-31", prioridade: "alta", status: "pendente", concluida: false, arquivado: false,
    }]),
    Financeiro: memoryEntity([]),
    EventoSistema: memoryEntity([{
      id: "evt-task-new", empresa_id: empresaId, entidade: "Tarefa", registro_id: "task-new", acao: "create",
      comando: "CriarTarefa", dados_anteriores: "{}", dados_posteriores: JSON.stringify({
        id: "task-new", cliente_id: "client-task", ciclo_mensal_id: "cycle-task", titulo: "Editar Reel 01",
        tipo: "edicao", responsavel_id: "editor-1", responsaveis_ids: ["editor-1"], prazo: "2026-10-31",
        prioridade: "alta", status: "pendente",
      }), data_evento: "2026-10-29T17:59:00.000Z",
    }]),
    ContratoDocumento: memoryEntity([]),
    ContratoAceiteEletronico: memoryEntity([]),
    CycleShare: memoryEntity([]),
    ClientPortalCredential: memoryEntity([]),
  };

  const response = await handleRequest(new Request("https://next.test/api/functions/processWhatsAppNotifications", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "event_notification_mirror" }),
  }), {
    createClient: () => ({ auth: { me: async () => ({ id: "automation-admin", role: "admin" }) }, asServiceRole: { entities }, cleanup() {} }),
    envGet: (name: string) => name === "NEXTOS_WHATSAPP_TOKEN_KEY" ? tokenSecret : name === "NEXTOS_PUBLIC_ORIGIN" ? "https://nextflowss.com" : undefined,
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentMessages.push(JSON.parse(String(init?.body || "{}")));
      return Response.json({ messageid: "msg-task-pref" });
    }) as typeof fetch,
    now: () => now,
  });
  const body = await response.json();

  eq(response.status, 200);
  eq(body.internalSent, 1);
  eq(sentMessages.length, 1);
  eq(sentMessages[0].number, "5598991111111");
  assert(String(sentMessages[0].text || "").includes("*Nova tarefa*"));
  assert(String(sentMessages[0].text || "").includes("Editar Reel 01"));
  assert(String(sentMessages[0].text || "").includes("📌 *Aviso*"));
});

Deno.test("notificação interna organiza cliente, período e prazo em bloco legível", () => {
  const text = formatNotificationBatch([
    {
      key: "task-format",
      type: "tarefa_atribuida",
      title: "Nova tarefa",
      message: "SIMULAÇÃO · Revisar vídeo para aprovação\nCliente: Dgustar · Período: 01/11 a 30/11\nPrazo: 07/11",
    },
  ], {
    audience: "internal",
    internalOrigin: "https://nextflowss.com/os",
  });

  eq(text, [
    "📌 *Aviso*",
    "",
    "*Nova tarefa*",
    "• SIMULAÇÃO · Revisar vídeo para aprovação",
    "",
    "Cliente: Dgustar",
    "Período: 01/11 a 30/11  Prazo: 07/11",
    "",
    "🔗 *Abrir Next OS*",
    "https://nextflowss.com/os",
  ].join("\n"));
});

Deno.test("agenda nova e lembretes de gravação usam cabeçalho e bloco de data claros", () => {
  const scheduled = formatNotificationBatch([{
    key: "agenda-new",
    type: "agenda_criada",
    title: "Nova gravação agendada",
    message: "Cliente: Top Fit Academia\nData: 13/11 às 16:00",
  }], {
    audience: "internal",
    internalOrigin: "https://nextflowss.com/os",
  });
  assert(scheduled.includes("📅 *Agenda*"));
  assert(scheduled.includes("*Nova gravação agendada*"));
  assert(scheduled.includes("Cliente: Top Fit Academia"));
  assert(scheduled.includes("Data: 13/11 às 16:00"));
  assert(!scheduled.includes("• Cliente: Top Fit Academia"));
  assert(!scheduled.includes("Período:"));
  assert(scheduled.includes("Cliente: Top Fit Academia\nData: 13/11 às 16:00"));

  const reminder = formatNotificationBatch([{
    key: "agenda-two-hours",
    type: "agenda_gravacao",
    title: "Gravação em 2 horas",
    message: "Cliente: Top Fit Academia\nData: 13/11 às 16:00",
  }], {
    audience: "internal",
    internalOrigin: "https://nextflowss.com/os",
  });
  assert(reminder.includes("⏰ *Lembrete*"));
  assert(reminder.includes("*Gravação em 2 horas*"));
  assert(!reminder.includes("Período:"));

  const clientAgenda = formatNotificationBatch([{
    key: "portal-agenda-new",
    type: "agenda_gravacao",
    title: "Nova gravação agendada",
    message: "Empresa: Top Fit Academia\nData: 13/11 às 16:00",
  }], {
    audience: "portal",
    portalUrl: "https://nextflowss.com/portal?c=top-fit",
    recipientLabel: "Top Fit Academia",
  });
  assert(clientAgenda.includes("*Nova gravação agendada*\nEmpresa: Top Fit Academia\nData: 13/11 às 16:00"));
  eq((clientAgenda.match(/Empresa: Top Fit Academia/g) || []).length, 1);
  assert(!clientAgenda.includes("Período:"));

  const clientReminder = formatNotificationBatch([{
    key: "portal-agenda-two-hours",
    type: "agenda_gravacao",
    title: "Gravação em 2 horas",
    message: "Empresa: Top Fit Academia\nData: 13/11 às 16:00",
  }], {
    audience: "portal",
    portalUrl: "https://nextflowss.com/portal?c=top-fit",
    recipientLabel: "Top Fit Academia",
  });
  assert(clientReminder.includes("*Gravação em 2 horas*\nEmpresa: Top Fit Academia\nData: 13/11 às 16:00"));
  assert(!clientReminder.includes("Período:"));
});

Deno.test("Portal identifica a empresa e compacta cobranças e publicações repetidas", () => {
  const text = formatNotificationBatch([
    { key: "fin-1", type: "financeiro", title: "Lembrete de pagamento", message: "mensalidade 01/02 · em aberto R$ 195,00 · vencimento 01/11" },
    { key: "fin-2", type: "financeiro", title: "Lembrete de pagamento", message: "mensalidade 02/02 · em aberto R$ 195,00 · vencimento 16/11" },
    { key: "pub-1", type: "publicacao", title: "Conteúdo publicado", message: "Reel 01" },
    { key: "pub-2", type: "publicacao", title: "Conteúdo publicado", message: "Reel 02" },
  ], {
    audience: "portal",
    portalUrl: "https://nextflowss.com/portal?c=top-fit",
    recipientLabel: "Top Fit Academia",
  });

  assert(text.includes("📌 *Avisos*"));
  assert(text.includes("Empresa: Top Fit Academia"));
  assert(text.includes("_4 novas atualizações_"));
  assert(text.includes("*2 pendências financeiras*"));
  assert(text.includes("*2 conteúdos publicados*"));
  assert(text.includes("mensalidade 01/02"));
  assert(text.includes("mensalidade 02/02"));
  assert(text.includes("Reel 01"));
  assert(text.includes("Reel 02"));
  eq((text.match(/\*Lembrete de pagamento\*/g) || []).length, 0);
  eq((text.match(/\*Conteúdo publicado\*/g) || []).length, 0);
});

Deno.test("lead não recebe notificações operacionais do Portal", async () => {
  const empresaId = "tenant-lead-block";
  const tokenSecret = "test-whatsapp-lead-block";
  const encrypted = await encryptWhatsAppToken("instance-token-lead", tokenSecret);
  let fetchCalls = 0;

  const entities: Record<string, any> = {
    Empresa: memoryEntity([{ id: empresaId, nome: "Empresa Teste", status: "ativa", plano: "business", arquivado: false }]),
    WhatsAppConnection: memoryEntity([{
      id: "wa-lead",
      empresa_id: empresaId,
      status: "connected",
      arquivado: false,
      primary: true,
      notificacoes_habilitadas: true,
      numero_conectado: "5598000000000",
      server_url: "https://uazapi.test",
      token_ciphertext: encrypted.ciphertext,
      token_iv: encrypted.iv,
    }]),
    WhatsAppNotificationDelivery: memoryEntity([]),
    UsuarioAcesso: memoryEntity([]),
    Cliente: memoryEntity([{
      id: "client-lead",
      empresa_id: empresaId,
      status: "lead",
      arquivado: false,
      nome: "Lead Teste",
      telefone_whatsapp: "98999991111",
    }]),
    Contrato: memoryEntity([]),
    CicloMensal: memoryEntity([{
      id: "cycle-lead",
      empresa_id: empresaId,
      cliente_id: "client-lead",
      mes_referencia: "2026-11",
      status_do_ciclo: "em_andamento",
      arquivado: false,
    }]),
    Projeto: memoryEntity([]),
    PecaConteudo: memoryEntity([{
      id: "piece-lead",
      empresa_id: empresaId,
      cliente_id: "client-lead",
      ciclo_mensal_id: "cycle-lead",
      nome_peca: "Vídeo lead",
      tipo_de_peca: "reels",
      status_da_peca: "aguardando_aprovacao",
      status_recalculado_em: "2026-11-07T12:00:00.000Z",
      arquivado: false,
    }]),
    RoteiroGeracao: memoryEntity([]),
    Agenda: memoryEntity([]),
    Tarefa: memoryEntity([]),
    Financeiro: memoryEntity([]),
    EventoSistema: memoryEntity([]),
    ContratoDocumento: memoryEntity([]),
    ContratoAceiteEletronico: memoryEntity([]),
    CycleShare: memoryEntity([]),
    ClientPortalCredential: memoryEntity([]),
  };

  const response = await handleRequest(new Request("https://next.test/api/functions/processWhatsAppNotifications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "scheduled_notification_mirror" }),
  }), {
    createClient: () => ({
      auth: { me: async () => ({ id: "automation-admin", role: "admin" }) },
      asServiceRole: { entities },
      cleanup() {},
    }),
    envGet: (name: string) => name === "NEXTOS_WHATSAPP_TOKEN_KEY" ? tokenSecret : undefined,
    fetchImpl: (async () => {
      fetchCalls += 1;
      return Response.json({ messageid: "should-not-send" });
    }) as typeof fetch,
    now: () => new Date("2026-11-07T15:00:00.000Z"),
  });
  const body = await response.json();

  eq(response.status, 200);
  eq(body.portalSent, 0);
  eq(fetchCalls, 0);
});

Deno.test("lote do WhatsApp elimina chaves repetidas antes de montar a mensagem", async () => {
  const tokenSecret = "test-whatsapp-batch-dedup";
  const encrypted = await encryptWhatsAppToken("instance-token-dedup", tokenSecret);
  const deliveries: any[] = [];
  const sentMessages: any[] = [];
  const entities: Record<string, any> = {
    WhatsAppConnection: memoryEntity([{
      id: "wa-dedup",
      empresa_id: "tenant-dedup",
      status: "connected",
      arquivado: false,
      primary: true,
      notificacoes_habilitadas: true,
      numero_conectado: "5598000000000",
      server_url: "https://uazapi.test",
      token_ciphertext: encrypted.ciphertext,
      token_iv: encrypted.iv,
    }]),
    WhatsAppNotificationDelivery: memoryEntity(deliveries),
  };

  const result = await sendNotificationBatch({
    entities,
    empresaId: "tenant-dedup",
    audience: "internal",
    recipientId: "user-dedup",
    phone: "5598999999999",
    items: [
      { key: "same-key", type: "tarefa_atribuida", title: "Nova tarefa", message: "Editar Reel 01" },
      { key: "same-key", type: "tarefa_atribuida", title: "Nova tarefa", message: "Editar Reel 01" },
    ],
    internalOrigin: "https://nextflowss.com/os",
    envGet: (name: string) => name === "NEXTOS_WHATSAPP_TOKEN_KEY" ? tokenSecret : undefined,
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentMessages.push(JSON.parse(String(init?.body || "{}")));
      return Response.json({ messageid: "msg-dedup" });
    }) as typeof fetch,
    now: new Date("2026-11-03T17:35:00.000Z"),
  });

  eq(result.sent, 1);
  eq(sentMessages.length, 1);
  eq(deliveries.filter((item) => item.status === "sent").length, 1);
  const text = String(sentMessages[0]?.text || "");
  eq((text.match(/\*Nova tarefa\*/g) || []).length, 1);
});

Deno.test("duas execuções concorrentes não enviam a mesma chave duas vezes", async () => {
  const tokenSecret = "test-whatsapp-concurrent-dedup";
  const encrypted = await encryptWhatsAppToken("instance-token-concurrent", tokenSecret);
  const deliveries: any[] = [];
  const sentMessages: any[] = [];
  const entities: Record<string, any> = {
    WhatsAppConnection: memoryEntity([{
      id: "wa-concurrent",
      empresa_id: "tenant-concurrent",
      status: "connected",
      arquivado: false,
      primary: true,
      notificacoes_habilitadas: true,
      numero_conectado: "5598000000000",
      server_url: "https://uazapi.test",
      token_ciphertext: encrypted.ciphertext,
      token_iv: encrypted.iv,
    }]),
    WhatsAppNotificationDelivery: memoryEntity(deliveries),
  };
  const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sentMessages.push(JSON.parse(String(init?.body || "{}")));
    return Response.json({ messageid: `msg-concurrent-${sentMessages.length}` });
  }) as typeof fetch;
  const makeOptions = (now: Date) => ({
    entities,
    empresaId: "tenant-concurrent",
    audience: "internal" as const,
    recipientId: "user-concurrent",
    phone: "5598999999999",
    items: [{ key: "concurrent-key", type: "tarefa_atribuida", title: "Nova tarefa", message: "Editar Reel 01" }],
    internalOrigin: "https://nextflowss.com/os",
    envGet: (name: string) => name === "NEXTOS_WHATSAPP_TOKEN_KEY" ? tokenSecret : undefined,
    fetchImpl,
    now,
  });

  await Promise.all([
    sendNotificationBatch(makeOptions(new Date("2026-11-03T17:35:00.000Z"))),
    sendNotificationBatch(makeOptions(new Date("2026-11-03T17:35:00.000Z"))),
  ]);
  assert(sentMessages.length <= 1, "execuções concorrentes não podem enviar duas mensagens");

  await sendNotificationBatch(makeOptions(new Date("2026-11-03T17:38:00.000Z")));
  eq(sentMessages.length, 1);
  eq(deliveries.filter((item) => item.status === "sent" && item.notification_key === "concurrent-key").length, 1);
});

Deno.test("eventos técnicos não viram nova tarefa nem ciclo iniciado e eventos equivalentes compartilham chave", () => {
  const task = {
    id: "task-tech",
    cliente_id: "client-tech",
    ciclo_mensal_id: "cycle-tech",
    titulo: "Editar vídeo",
    status: "pendente",
    prazo: "2026-11-18",
    created_date: "2026-11-03T17:31:00.000Z",
    responsavel_id: "owner-1",
    responsaveis_ids: ["owner-1"],
  };
  const cycle = {
    id: "cycle-tech",
    cliente_id: "client-tech",
    contrato_id: "contract-tech",
    mes_referencia: "2026-10",
    prazo_do_mes: "2026-11-18",
    status_do_ciclo: "em_andamento",
    responsavel_id: "owner-1",
    responsaveis_ids: ["owner-1"],
  };
  const lookups: any = {
    pieces: new Map(),
    tasks: new Map([["task-tech", task]]),
    scripts: new Map(),
    contracts: new Map([["contract-tech", { id: "contract-tech", data_inicio: "2026-10-19", data_fim: "2027-01-18", duracao_minima_meses: 3 }]]),
    cycles: new Map([["cycle-tech", cycle]]),
    projects: new Map(),
    clients: new Map([["client-tech", { id: "client-tech", nome: "Cliente Tech" }]]),
    taskList: [task],
  };

  const technicalTask = eventNotification({
    id: "evt-task-tech",
    entidade: "Tarefa",
    registro_id: "task-tech",
    acao: "update",
    comando: "nextos_update_Tarefa",
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify({ operacao: "update" }),
    data_evento: "2026-11-03T17:31:00.000Z",
  }, lookups);
  eq(technicalTask, null);

  const technicalCycle = eventNotification({
    id: "evt-cycle-tech",
    entidade: "CicloMensal",
    registro_id: "cycle-tech",
    acao: "update",
    comando: "nextos_update_CicloMensal",
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify({ operacao: "update" }),
    data_evento: "2026-11-03T17:31:00.000Z",
  }, lookups);
  eq(technicalCycle, null);

  const first = eventNotification({
    id: "evt-task-create-1",
    entidade: "Tarefa",
    registro_id: "task-tech",
    acao: "create",
    comando: "nextos_create_Tarefa",
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify(task),
    data_evento: "2026-11-03T17:31:00.000Z",
  }, lookups);
  const second = eventNotification({
    id: "evt-task-create-2",
    entidade: "Tarefa",
    registro_id: "task-tech",
    acao: "create",
    comando: "nextos_create_Tarefa",
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify(task),
    data_evento: "2026-11-03T17:32:30.000Z",
  }, lookups);
  assert(first);
  assert(second);
  eq(first.key, second.key);

  const assignmentRightAfterCreate = eventNotification({
    id: "evt-task-assigned",
    entidade: "Tarefa",
    registro_id: "task-tech",
    acao: "responsible_assigned",
    comando: "responsible_assigned",
    dados_anteriores: JSON.stringify({ responsavel_id: "" }),
    dados_posteriores: JSON.stringify({ responsavel_id: "owner-1" }),
    data_evento: "2026-11-03T17:31:20.000Z",
  }, lookups);
  eq(assignmentRightAfterCreate, null);
});

Deno.test("gravação em andamento com próxima data agendada não vira tarefa atrasada", () => {
  const task = {
    id: "task-recording",
    tipo: "gravacao",
    titulo: "Gravar conteúdos",
    status: "em_andamento",
    prazo: "2026-11-01",
    ciclo_mensal_id: "cycle-recording",
    cliente_id: "client-recording",
    responsavel_id: "owner-recording",
  };
  const lookups = {
    cycles: new Map([["cycle-recording", {
      id: "cycle-recording",
      cliente_id: "client-recording",
      contrato_id: "contract-recording",
      mes_referencia: "2026-11",
      prazo_do_mes: "2026-11-30",
    }]]),
    contracts: new Map([["contract-recording", {
      id: "contract-recording",
      data_inicio: "2026-11-01",
      data_fim: "2027-04-30",
      duracao_minima_meses: 6,
    }]]),
    projects: new Map(),
    clients: new Map([["client-recording", { id: "client-recording", nome: "Cliente Gravação" }]]),
  };
  const now = new Date("2026-11-06T12:00:00-03:00");

  const scheduled = taskNotification(task, now, {
    lookups,
    agenda: [{
      id: "agenda-next",
      tipo: "gravacao",
      status: "agendado",
      data: "2026-11-10",
      tarefa_id: "task-recording",
      ciclo_mensal_id: "cycle-recording",
      arquivado: false,
    }],
  });
  eq(scheduled, null);

  const needsReview = taskNotification(task, now, { lookups, agenda: [] });
  eq(needsReview?.title, "Gravação sem nova data agendada");
  assert(String(needsReview?.message || "").includes("definir uma nova data de gravação"));
  assert(String(needsReview?.message || "").includes("Cliente: Cliente Gravação"));
  assert(!String(needsReview?.message || "").includes("Período:"));
  eq(needsReview?.priority, "normal");

  const pending = taskNotification({ ...task, status: "pendente" }, now, { lookups, agenda: [] });
  assert(String(pending?.title || "").includes("atrasada"));
});

Deno.test("régua de gravação usa 1 dia e 2 horas no interno e somente 2 horas no cliente", () => {
  const knownAt = "2026-11-12T08:00:00-03:00";
  eq(
    portalRecordingReminderStage("2026-11-14", "08:00", knownAt, new Date("2026-11-13T08:00:00-03:00"), "internal")?.key,
    "day_before",
  );
  eq(
    portalRecordingReminderStage("2026-11-14", "08:00", knownAt, new Date("2026-11-13T08:00:00-03:00"), "portal"),
    null,
  );
  eq(
    portalRecordingReminderStage("2026-11-13", "10:00", "2026-11-12T08:00:00-03:00", new Date("2026-11-13T08:30:00-03:00"), "internal")?.key,
    "two_hours",
  );
  eq(
    portalRecordingReminderStage("2026-11-13", "10:00", "2026-11-12T08:00:00-03:00", new Date("2026-11-13T08:30:00-03:00"), "portal")?.title,
    "Gravação em 2 horas",
  );
});

Deno.test("temas do roteiro no WhatsApp do cliente ficam em lista legível", () => {
  const text = formatNotificationBatch([{
    key: "portal-script-format",
    type: "roteiro_aprovacao_pendente",
    title: "Roteiro disponível para aprovação",
    message: [
      "Cliente: Top Fit Academia",
      "Período: 01/11 a 30/11",
      "Roteiros:",
      "• O aniversário é da Top Fit. O presente pode ser seu.",
      "• Quem faz parte do seu treino?",
      "• Dezembro em dupla",
      "Status: aguardando aprovação",
    ].join("\n"),
  }], {
    audience: "portal",
    portalUrl: "https://nextflowss.com/portal?c=top-fit",
    recipientLabel: "Top Fit Academia",
  });

  assert(text.includes("*Roteiros:*"));
  assert(text.includes("\n• O aniversário é da Top Fit. O presente pode ser seu.\n"));
  assert(text.includes("\n• Quem faz parte do seu treino?\n"));
  assert(text.includes("\n• Dezembro em dupla\n"));
  assert(!text.includes("presente pode ser seu. · Quem faz parte"));
});

Deno.test("gatilho por evento não reenvia lembrete periódico de tarefa atrasada", async () => {
  const empresaId = "tenant-event-scope";
  const sentMessages: any[] = [];
  const empty = () => memoryEntity([]);
  const entities: Record<string, any> = {
    Empresa: memoryEntity([{ id: empresaId, nome: "Empresa", status: "ativa", plano: "business", arquivado: false }]),
    UsuarioAcesso: memoryEntity([{
      id: "user-event", empresa_id: empresaId, status: "ativo", arquivado: false,
      papel: "admin", whatsapp_notificacoes_habilitadas: true, whatsapp_numero_autorizado: "5598999999999",
      modulos_habilitados: ["tarefas"], whatsapp_notificacoes_tipos: ["tarefas", "agenda"],
    }]),
    Cliente: empty(), CicloMensal: empty(), PecaConteudo: empty(), RoteiroGeracao: empty(),
    Agenda: empty(), Financeiro: empty(), EventoSistema: empty(), ContratoDocumento: empty(),
    ContratoAceiteEletronico: empty(),
    Tarefa: memoryEntity([{
      id: "task-overdue", empresa_id: empresaId, tipo: "gravacao", titulo: "Gravar vídeos",
      status: "em_andamento", prazo: "2026-11-01", responsavel_id: "user-event",
    }]),
  };

  const response = await handleRequest(new Request("https://nextos.test/api/functions/processWhatsAppNotifications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "event_notification_mirror", empresaId }),
  }), {
    createClient: () => ({
      auth: { me: async () => ({ id: "automation-admin", role: "admin" }) },
      asServiceRole: { entities },
      cleanup() {},
    }),
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentMessages.push(JSON.parse(String(init?.body || "{}")));
      return Response.json({ messageid: "unexpected" });
    }) as typeof fetch,
    now: () => new Date("2026-11-13T08:12:00-03:00"),
  });
  const result = await response.json();
  eq(response.status, 200);
  eq(result.internalSent, 0);
  eq(sentMessages.length, 0);
});

Deno.test("projeto notifica criação, início, aprovação e conclusão com responsável", () => {
  const baseProject = {
    id: "project-1",
    cliente_id: "client-project",
    nome_projeto: "Campanha de inauguração",
    responsavel_id: "owner-project",
    responsaveis_ids: ["owner-project"],
    prazo: "2026-11-20",
  };
  const lookups: any = {
    pieces: new Map(),
    tasks: new Map(),
    scripts: new Map(),
    contracts: new Map(),
    cycles: new Map(),
    projects: new Map([["project-1", { ...baseProject, status: "planejamento" }]]),
    clients: new Map([["client-project", { id: "client-project", nome: "Cliente Projeto" }]]),
    taskList: [],
  };

  const created = eventNotification({
    id: "evt-project-create",
    entidade: "Projeto",
    registro_id: "project-1",
    acao: "create",
    comando: "nextos_create_Projeto",
    dados_anteriores: "{}",
    dados_posteriores: JSON.stringify({ ...baseProject, status: "planejamento" }),
    data_evento: "2026-11-03T17:40:00.000Z",
  }, lookups);
  eq(created?.type, "projeto_criado");
  eq(created?.title, "Novo projeto");
  eq(created?.ownerIds, ["owner-project"]);

  const transition = (from: string, to: string) => eventNotification({
    id: `evt-project-${to}`,
    entidade: "Projeto",
    registro_id: "project-1",
    acao: "update",
    comando: "nextos_update_Projeto",
    dados_anteriores: JSON.stringify({ ...baseProject, status: from }),
    dados_posteriores: JSON.stringify({ ...baseProject, status: to }),
    data_evento: "2026-11-03T17:41:00.000Z",
  }, lookups);

  eq(transition("planejamento", "em_andamento")?.type, "projeto_iniciado");
  eq(transition("em_andamento", "aprovacao")?.type, "projeto_aprovacao");
  eq(transition("aprovacao", "concluido")?.type, "projeto_concluido");
});

