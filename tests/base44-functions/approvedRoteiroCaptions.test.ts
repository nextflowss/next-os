import { ensureCycleDeliverablesOnServer } from "../../base44/shared/recording-deliverables.ts";
import { findApprovedRoteiroForDeliverable, loadApprovedCycleRoteiroPackage } from "../../base44/shared/approved-roteiro-captions.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}
function assert(value: unknown, message = "Assertion failed") {
  if (!value) throw new Error(message);
}

function fixture(options: {
  crossTenant?: boolean;
  newerDraft?: boolean;
  noMarker?: boolean;
  failedScriptRead?: boolean;
} = {}) {
  const empresaId = "empresa-a";
  const cycleId = "cycle-1";
  const clientId = "client-1";
  const conversationId = "chat-1";
  const task = { id: "task-1", ciclo_mensal_id: cycleId, cliente_id: clientId, tipo: "gravacao",
    titulo: "Gravar e enviar materiais", status: "em_andamento", responsavel_id: "editor-1", arquivado: false };
  const created: any[] = [];
  const videos = [
    { num: 1, titulo: "Movimento também é cuidado", formato: "Reels", legenda: "Legenda do Reel 01" },
    { num: 2, titulo: "Pedalada Outubro Rosa", formato: "Reels", legenda: "Legenda do Reel 02" },
    { num: 3, titulo: "Por que se movimentar?", formato: "Reels", legenda: "Legenda do Reel 03" },
    { num: 4, titulo: "O momento perfeito não vem", formato: "Reels", legenda: "Legenda do Reel 04" },
  ];
  const messages = [
    { id: "assistant-1", empresa_id: empresaId, conversa_id: conversationId, role: "assistant", ordem: 2, conteudo: "4 roteiros" },
    ...options.noMarker ? [] : [{
      id: "marker", empresa_id: empresaId, conversa_id: conversationId, role: "system", ordem: 3,
      conteudo: "__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:" +
        JSON.stringify({ approvedAt: "2026-10-13T17:11:57Z", sourceMessageId: "assistant-1", videos }),
    }],
    ...options.newerDraft ? [{ id: "assistant-2", empresa_id: empresaId, conversa_id: conversationId,
      role: "assistant", ordem: 4, conteudo: "Roteiros revisados ainda não aprovados" }] : [],
  ];
  const entities: any = {
    CicloMensal: { get: async (id: string) => id === cycleId
      ? { id: cycleId, empresa_id: empresaId, cliente_id: clientId, produto_id: "product-1",
        prazo_do_mes: "2026-10-31", responsavel_id: "editor-1", arquivado: false } : null },
    Tarefa: { filter: async () => [task] },
    Catalogo: { get: async () => ({ id: "product-1", empresa_id: empresaId,
      nome_produto: "Assinatura de Reels", qtd_videos: 4, qtd_cards: 1 }) },
    PecaConteudo: {
      filter: async () => created,
      create: async (payload: Record<string, unknown>) => {
        const piece = { id: `piece-${created.length + 1}`, ...payload };
        created.push(piece);
        return piece;
      },
    },
    RoteiroGeracao: { filter: async (query: Record<string, any>) => {
      assertEquals(query.empresa_id, empresaId);
      assertEquals(query.ciclo_mensal_id, cycleId);
      if (options.failedScriptRead) throw new Error("simulated script read outage");
      return [{ id: "generation-1", empresa_id: empresaId, ciclo_mensal_id: cycleId, cliente_id: clientId,
        conversa_id: conversationId, gerado_em: "2026-10-13T15:24:42Z",
        mensagem_assistente_id: "assistant-1", aprovacao_cliente_status: "aprovado" }];
    } },
    ConversaIA: { get: async () => ({
      id: conversationId, empresa_id: options.crossTenant ? "empresa-b" : empresaId,
      cliente_id: clientId, ciclo_mensal_id: cycleId, tipo: "roteiro",
    }) },
    MensagemIA: { filter: async (query: Record<string, any>) => {
      assertEquals(query.empresa_id, empresaId);
      assertEquals(query.conversa_id, conversationId);
      return messages;
    } },
  };
  return { entities, task, created, videos, empresaId, cycleId, clientId };
}

Deno.test("gravação em andamento libera Reels com título e legenda aprovados, sem concluir o lote", async () => {
  const state = fixture();
  const result = await ensureCycleDeliverablesOnServer({
    entities: state.entities, task: state.task, empresaId: state.empresaId,
  });
  assertEquals(result.created.length, 5);
  for (let index = 0; index < 4; index++) {
    const piece = state.created[index];
    assertEquals(piece.nome_peca, `Reel ${String(index + 1).padStart(2, "0")}`);
    assertEquals(piece.legenda_pronta, state.videos[index].legenda);
    assertEquals(piece.tema_titulo, state.videos[index].titulo);
    assertEquals(piece.roteiro_conversa_id, "chat-1");
    assertEquals(piece.status_roteiro, "gerado");
    assertEquals(piece.status_da_peca, "producao");
    assertEquals(JSON.parse(piece.roteiros_ia).ideias[0].legenda, state.videos[index].legenda);
  }
  assertEquals(state.created[4].nome_peca, "Card");
  assertEquals(state.created[4].legenda_pronta, "");
  assertEquals(result.warning, "");

  // A primeira gravação pode ser editada e enviada sem esperar as outras.
  state.created[0].link_do_arquivo = "https://drive.google.com/file/d/first-video/view";
  state.created[0].tema_titulo = "Título ajustado pelo editor";

  // Retry depois de perder a tela do Safari não duplica peças nem sobrescreve.
  const retried = await ensureCycleDeliverablesOnServer({
    entities: state.entities, task: state.task, empresaId: state.empresaId,
  });
  assertEquals(retried.created.length, 0);
  assertEquals(retried.skipped, 5);
  assertEquals(state.created.length, 5);
  assertEquals(state.created[0].tema_titulo, "Título ajustado pelo editor");
  assertEquals(state.created[0].link_do_arquivo, "https://drive.google.com/file/d/first-video/view");

  // Video ja enviado nao recebe automaticamente legenda em branco.
  state.created[0].legenda_pronta = "";
  await ensureCycleDeliverablesOnServer({
    entities: state.entities, task: state.task, empresaId: state.empresaId,
  });
  assertEquals(state.created[0].legenda_pronta, "");
});

Deno.test("não associa legendas quando conversa pertence a outra empresa", async () => {
  const state = fixture({ crossTenant: true });
  const result = await ensureCycleDeliverablesOnServer({
    entities: state.entities, task: state.task, empresaId: state.empresaId,
  });
  assertEquals(result.created.length, 5);
  assert(state.created.every((piece) => !piece.legenda_pronta && !piece.roteiro_conversa_id));
});

Deno.test("não aproveita pacote antigo depois de nova versão ainda não aprovada", async () => {
  const state = fixture({ newerDraft: true });
  const result = await ensureCycleDeliverablesOnServer({
    entities: state.entities, task: state.task, empresaId: state.empresaId,
  });
  assertEquals(result.created.length, 5);
  assert(state.created.every((piece) => !piece.legenda_pronta));
});

Deno.test("falha ao consultar roteiros preserva a criação e retorna aviso recuperável", async () => {
  const state = fixture({ failedScriptRead: true });
  const result = await ensureCycleDeliverablesOnServer({
    entities: state.entities, task: state.task, empresaId: state.empresaId,
  });
  assertEquals(result.created.length, 5);
  assert(result.warning.includes("vinculação"));
});

Deno.test("não associa legenda de Reel a Story nem roteiro inválido a outro número", () => {
  const approved = {
    conversationId: "chat", total: 4,
    videos: new Map<number, any>([[3, { num: 3, titulo: "Reel 03", formato: "Reels", legenda: "Legenda exata do 03" }]]),
  };
  assertEquals(findApprovedRoteiroForDeliverable(approved, { name: "Reel 03", type: "reels" })?.caption, "Legenda exata do 03");
  assertEquals(findApprovedRoteiroForDeliverable(approved, { name: "Reel 02", type: "reels" }), null);
  assertEquals(findApprovedRoteiroForDeliverable(approved, { name: "Story 03", type: "stories" }), null);
});


Deno.test("versão revisada e aprovada no Portal sem marcador sincroniza títulos e legendas", async () => {
  const state = fixture({ noMarker: true });
  const revisedText = state.videos.map((video) => [
    `**Vídeo ${video.num}**`,
    `**Título do vídeo:** ${video.titulo} revisado`,
    "**Formato:** Reels",
    "### Publicação",
    "**Legenda para publicação:**",
    `Legenda revisada ${video.num}`,
    "**Versão resumida para o cliente:** Resumo",
  ].join("\n")).join("\n\n---\n");
  const approvedGeneration = {
    id: "generation-1", empresa_id: state.empresaId, cliente_id: state.clientId,
    ciclo_mensal_id: state.cycleId, conversa_id: "chat-1",
    quantidade_roteiros: 4, aprovacao_cliente_status: "aprovado",
    aprovacao_cliente_em: "2026-10-16T12:00:00.000Z",
    drive_cliente_pdf_saved_at: "2026-10-15T19:40:00.000Z",
    drive_producao_pdf_saved_at: "2026-10-15T19:41:00.000Z",
    drive_cliente_pdf_content_hash: "hash-cliente",
    drive_producao_pdf_content_hash: "hash-producao",
    gerado_em: "2026-10-15T01:00:00.000Z",
    mensagem_assistente_id: "mensagem-original",
  };
  state.entities.RoteiroGeracao.filter = async () => [approvedGeneration];
  state.entities.MensagemIA.filter = async () => [
    { id: "mensagem-original", role: "assistant", ordem: 2,
      created_date: "2026-10-15T01:00:00.000Z", conteudo: "Primeiro rascunho" },
    { id: "mensagem-revisada", role: "assistant", ordem: 10,
      created_date: "2026-10-15T17:20:00.000Z", conteudo: revisedText },
  ];
  state.entities.PecaConteudo.update = async (id: string, data: Record<string, unknown>) => {
    const piece = state.created.find((item: any) => item.id === id);
    Object.assign(piece, data);
    return piece;
  };
  const approved = await loadApprovedCycleRoteiroPackage({
    entities: state.entities, empresaId: state.empresaId, cycleId: state.cycleId, clientId: state.clientId,
  });
  assertEquals(approved?.videos.size, 4);
  assertEquals(approved?.videos.get(1)?.titulo, "Movimento também é cuidado revisado");
  const first = await ensureCycleDeliverablesOnServer({
    entities: state.entities, task: state.task, empresaId: state.empresaId,
  });
  assertEquals(first.created.length, 5);
  assertEquals(state.created[0].tema_titulo, "Movimento também é cuidado revisado");
  assertEquals(state.created[0].legenda_pronta, "Legenda revisada 1");

  // O editor já ajustou o segundo; completar só o que está em branco.
  state.created[0].tema_titulo = "";
  state.created[0].legenda_pronta = "";
  state.created[0].roteiro_conversa_id = "";
  state.created[0].status_roteiro = "";
  state.created[0].roteiros_ia = "";
  state.created[1].tema_titulo = "Título personalizado";
  const repaired = await ensureCycleDeliverablesOnServer({
    entities: state.entities, task: state.task, empresaId: state.empresaId,
  });
  assertEquals(repaired.created.length, 0);
  assertEquals(repaired.updated, 1);
  assertEquals(state.created[0].legenda_pronta, "Legenda revisada 1");
  assertEquals(state.created[0].roteiro_conversa_id, "chat-1");
  assertEquals(state.created[1].tema_titulo, "Título personalizado");
  assertEquals(state.created.length, 5);

  // Um rascunho novo, posterior aos PDFs, nunca herda aprovação antiga.
  state.entities.MensagemIA.filter = async () => [
    { id: "mensagem-nova", role: "assistant", ordem: 11,
      created_date: "2026-10-16T13:00:00.000Z", conteudo: revisedText },
  ];
  const stale = await loadApprovedCycleRoteiroPackage({
    entities: state.entities, empresaId: state.empresaId, cycleId: state.cycleId, clientId: state.clientId,
  });
  assertEquals(stale, null);
});

Deno.test("somente pacote com marcador aprovado e sem revisão nova é carregado", async () => {
  const state = fixture({ noMarker: true });
  const approved = await loadApprovedCycleRoteiroPackage({
    entities: state.entities, empresaId: state.empresaId, cycleId: state.cycleId, clientId: state.clientId,
  });
  assertEquals(approved, null);
});
