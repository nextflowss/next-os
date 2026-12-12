import { handleRequest } from "../../base44/functions/cycleShare/handler.ts";
import { hashPortalPin, issuePortalSession } from "../../base44/shared/client-portal-security.ts";
import { withAccessEntities } from "./access-fixtures.ts";

function eq(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error("Expected " + JSON.stringify(expected) + ", got " + JSON.stringify(actual));
  }
}
Deno.test("aceite real no Portal encerra Roteiros e sincroniza somente o Reel alterado sem parar gravacao", async () => {
  const empresaId = "tenant", clientId = "cliente", cycleId = "ciclo", conversationId = "conversa", token = "link";
  const secret = "integration-selective-secret";
  Deno.env.set("NEXTOS_PORTAL_PIN_KEY", secret);
  const pinUpdatedAt = "2026-10-01T12:00:00.000Z";
  const cycle = { id: cycleId, empresa_id: empresaId, cliente_id: clientId, contrato_id: "contract-1",
    produto_id: "produto", mes_referencia: "2026-10", status_do_ciclo: "em_andamento", arquivado: false };
  const old = [{ num: 1, titulo: "Reel antigo 1", legenda: "Legenda 1", formato: "Reels" },
    { num: 2, titulo: "Reel antigo 2", legenda: "Legenda 2", formato: "Reels" }];
  const latest = [{ ...old[0] }, { ...old[1], titulo: "Novo roteiro do Reel 2", legenda: "Nova legenda 2" }];
  const pieces = old.map((video) => ({
    id: "piece-" + video.num, empresa_id: empresaId, cliente_id: clientId, ciclo_mensal_id: cycleId,
    nome_peca: "Reel 0" + video.num, ordem_da_peca: video.num, tipo_de_peca: "reels",
    tema_titulo: video.titulo, legenda_pronta: video.legenda, status_da_peca: "producao",
    roteiro_conversa_id: conversationId,
    roteiros_ia: JSON.stringify({ status: "roteiros_gerados", ideias: [video] }),
  }));
  const scriptTask = { id: "task-script", empresa_id: empresaId, ciclo_mensal_id: cycleId, tipo: "roteiro",
    status: "em_andamento", concluida: false, arquivado: false, peca_conteudo_id: "" };
  const recordingTask = { id: "task-record", empresa_id: empresaId, ciclo_mensal_id: cycleId, tipo: "gravacao",
    titulo: "Gravar, selecionar e enviar materiais para edição", status: "em_andamento", concluida: false,
    arquivado: false, peca_conteudo_id: "", responsavel_id: "editor" };
  const editingTask = { id: "task-edit", empresa_id: empresaId, ciclo_mensal_id: cycleId, tipo: "edicao",
    titulo: "Editar vídeos", status: "em_andamento", concluida: false, arquivado: false, peca_conteudo_id: "",
    responsavel_id: "editor" };
  const generation = {
    id: "generation", empresa_id: empresaId, cliente_id: clientId,
    ciclo_mensal_id: cycleId, conversa_id: conversationId, gerado_em: "2026-10-15T10:00:00.000Z",
    mensagem_assistente_id: "message-original", quantidade_roteiros: 2,
    aprovacao_cliente_status: "aguardando_cliente",
    drive_cliente_pdf_url: "https://drive.google.com/file/d/cliente/view",
    drive_producao_pdf_url: "https://drive.google.com/file/d/producao/view",
    drive_producao_pdf_file_id: "producao",
    drive_producao_pdf_saved_at: "2026-10-16T12:00:00.000Z",
  };
  const credential = { id:"credential-1", empresa_id:empresaId, cliente_id:clientId, pin_hash: await hashPortalPin("2468", clientId, secret), pin_updated_at: pinUpdatedAt };
  const entities = withAccessEntities({
    Empresa: {get: async (id:string) => id === empresaId ? {id, status:"ativa"} : null},
    CycleShare: { filter: async () => [{
      id: "share", empresa_id: empresaId, client_id: clientId, cycle_id: cycleId, token, enabled: true,
    }] },
    Cliente: { get: async () => ({ id: clientId, empresa_id: empresaId }) },
    Contrato: { get: async () => ({ id: "contract-1", empresa_id: empresaId, cliente_id: clientId, status_contrato: "ativo", tipo_valor: "mensal" }) },
    CicloMensal: { get: async () => cycle, filter: async () => [cycle] },
    ClientPortalCredential: { filter: async () => [credential] },
    Tarefa: {
      filter: async () => [scriptTask, recordingTask, editingTask],
      update: async (id: string, patch: Record<string, unknown>) => {
        const task = [scriptTask, recordingTask, editingTask].find((item) => item.id === id);
        Object.assign(task, patch);
        return task;
      },
    },
    RoteiroGeracao: {
      get: async () => generation,
      filter: async () => [generation],
      update: async (_id: string, patch: Record<string, unknown>) => { Object.assign(generation, patch); return generation; },
    },
    Catalogo: { get: async () => ({ id: "produto", empresa_id: empresaId, qtd_videos: 2 }) },
    PecaConteudo: {
      filter: async () => pieces,
      update: async (id: string, patch: Record<string, unknown>) => {
        const piece = pieces.find((item) => item.id === id);
        Object.assign(piece, patch);
        return piece;
      },
    },
    ConversaIA: { get: async () => ({
      id: conversationId, tipo: "roteiro", empresa_id: empresaId, cliente_id: clientId, ciclo_mensal_id: cycleId,
    }) },
    MensagemIA: { filter: async () => [
      { id: "message-original", role: "assistant", ordem: 1 },
      { id: "marker", role: "system", ordem: 2,
        conteudo: "__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:" + JSON.stringify({
          sourceMessageId: "message-original", videos: latest,
        }) },
    ] },
    EventoSistema: { create: async () => ({}) },
  }, null, "admin");
  const session = await issuePortalSession({
    token, clientId, cycleId, pinUpdatedAt, secret,
  });
  const request = new Request("https://nextos.test/api/functions/cycleShare", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operation: "client_approve_script", token, session, cycleId, scriptId: generation.id,
    }),
  });
  const response = await handleRequest(request, () => ({
    auth: { me: async () => null }, asServiceRole: { entities },
  }));
  const body = await response.json();
  eq(response.status, 200);
  eq(body.allApproved, true);
  eq(generation.aprovacao_cliente_status, "aprovado");
  eq(scriptTask.status, "concluida");
  eq(recordingTask.status, "em_andamento");
  eq(editingTask.status, "em_andamento");
  eq(pieces.length, 2);
  eq(pieces[0].tema_titulo, old[0].titulo);
  eq(pieces[0].legenda_pronta, old[0].legenda);
  eq(pieces[1].tema_titulo, latest[1].titulo);
  eq(pieces[1].legenda_pronta, latest[1].legenda);
  eq(pieces[1].status_da_peca, "producao");
});

Deno.test("primeira leva aprovada mantém tarefa de roteiros em andamento enquanto meta do ciclo não foi atingida", async () => {
  const empresaId = "tenant", clientId = "cliente", cycleId = "ciclo", conversationId = "conversa", token = "link-lotes";
  const secret = "integration-selective-secret";
  Deno.env.set("NEXTOS_PORTAL_PIN_KEY", secret);
  const pinUpdatedAt = "2026-10-01T12:00:00.000Z";
  const cycle = {
    id: cycleId, empresa_id: empresaId, cliente_id: clientId, contrato_id: "contract-1",
    mes_referencia: "2026-10", status_do_ciclo: "em_andamento", arquivado: false,
  };
  const scriptTask = {
    id: "task-script", empresa_id: empresaId, ciclo_mensal_id: cycleId, tipo: "roteiro",
    titulo: "Criar roteiros dos 4 vídeos no Roteiros IA",
    status: "em_andamento", concluida: false, arquivado: false, peca_conteudo_id: "",
  };
  const generation = {
    id: "generation-1", empresa_id: empresaId, cliente_id: clientId,
    ciclo_mensal_id: cycleId, conversa_id: conversationId, gerado_em: "2026-10-22T10:00:00.000Z",
    mensagem_assistente_id: "message-1", quantidade_roteiros: 2,
    aprovacao_cliente_status: "aguardando_cliente",
    drive_cliente_pdf_url: "https://drive.google.com/file/d/lote-1/view",
  };
  const credential = { id:"credential-1", empresa_id:empresaId, cliente_id:clientId, pin_hash: await hashPortalPin("2468", clientId, secret), pin_updated_at: pinUpdatedAt };
  const entities = withAccessEntities({
    Empresa: {get: async (id:string) => id === empresaId ? {id, status:"ativa"} : null},
    CycleShare: { filter: async () => [{
      id: "share", empresa_id: empresaId, client_id: clientId, cycle_id: cycleId, token, enabled: true,
    }] },
    Cliente: { get: async () => ({ id: clientId, empresa_id: empresaId }) },
    Contrato: { get: async () => ({ id: "contract-1", empresa_id: empresaId, cliente_id: clientId, status_contrato: "ativo", tipo_valor: "mensal" }) },
    CicloMensal: { get: async () => cycle, filter: async () => [cycle] },
    ClientPortalCredential: { filter: async () => [credential] },
    Tarefa: {
      filter: async () => [scriptTask],
      update: async (_id: string, patch: Record<string, unknown>) => {
        Object.assign(scriptTask, patch);
        return scriptTask;
      },
    },
    RoteiroGeracao: {
      get: async () => generation,
      filter: async () => [generation],
      update: async (_id: string, patch: Record<string, unknown>) => {
        Object.assign(generation, patch);
        return generation;
      },
    },
    PecaConteudo: { filter: async () => [], update: async () => ({}) },
    ConversaIA: { get: async () => ({
      id: conversationId, tipo: "roteiro", empresa_id: empresaId, cliente_id: clientId, ciclo_mensal_id: cycleId,
    }) },
    MensagemIA: { filter: async () => [
      { id: "message-1", role: "assistant", ordem: 1 },
      { id: "marker-1", role: "system", ordem: 2,
        conteudo: "__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:" + JSON.stringify({
          sourceMessageId: "message-1",
          videos: [
            { num: 1, titulo: "Roteiro 1", formato: "Reels" },
            { num: 2, titulo: "Roteiro 2", formato: "Reels" },
          ],
        }) },
    ] },
    EventoSistema: { create: async () => ({}) },
  }, null, "admin");

  const session = await issuePortalSession({ token, clientId, cycleId, pinUpdatedAt, secret });
  const response = await handleRequest(new Request("https://nextos.test/api/functions/cycleShare", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operation: "client_approve_script", token, session, cycleId, scriptId: generation.id,
    }),
  }), () => ({ auth: { me: async () => null }, asServiceRole: { entities } }));

  const body = await response.json();
  eq(response.status, 200);
  eq(body.allApproved, true);
  eq(body.approvedQuantity, 2);
  eq(body.expectedQuantity, 4);
  eq(body.targetReached, false);
  eq(body.taskSynced, false);
  eq(scriptTask.status, "em_andamento");
  eq(scriptTask.concluida, false);
});
