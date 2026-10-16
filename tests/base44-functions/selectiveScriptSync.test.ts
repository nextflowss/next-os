import { syncSelectiveApprovedRoteiros } from "../../base44/shared/selective-script-sync.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error("Expected " + JSON.stringify(expected) + ", received " + JSON.stringify(actual));
  }
}
function scenario() {
  const empresaId = "empresa-a", cycleId = "cycle-a", clientId = "client-a", conversationId = "chat-a";
  const old = Array.from({ length: 8 }, (_, index) => ({
    num: index + 1, titulo: "Roteiro original " + (index + 1), legenda: "Legenda original " + (index + 1),
    formato: "Reels", gancho: "Gancho " + (index + 1), ideia: "Ideia " + (index + 1),
  }));
  const revised = old.map((video) => video.num === 8 ? {
    ...video, titulo: "Último Reel substituído", legenda: "Legenda aprovada e revisada",
    gancho: "Novo gancho", ideia: "Nova ideia",
  } : { ...video });
  const pieces = old.map((video) => ({
    id: "piece-" + video.num, empresa_id: empresaId, cliente_id: clientId, ciclo_mensal_id: cycleId,
    ordem_da_peca: video.num, nome_peca: "Reel " + String(video.num).padStart(2,"0"),
    tipo_de_peca: "reels", arquivado: false, status_da_peca: "producao", publicado: false,
    tema_titulo: video.titulo, legenda_pronta: video.legenda, roteiro_conversa_id: conversationId,
    roteiro_drive_url: "https://drive.test/old",
    roteiros_ia: JSON.stringify({ status: "roteiros_gerados", ideias: [video] }),
  }));
  const generation = {
    id: "generation", empresa_id: empresaId, cliente_id: clientId, ciclo_mensal_id: cycleId,
    conversa_id: conversationId, gerado_em: "2026-10-01T10:00:00Z",
    mensagem_assistente_id: "assistant-1", aprovacao_cliente_status: "aprovado",
    aprovacao_cliente_em: "2026-10-16T12:00:00Z",
    drive_producao_pdf_url: "https://drive.test/revised", drive_producao_pdf_file_id: "revised-file",
    drive_producao_pdf_saved_at: "2026-10-16T11:30:00Z",
  };
  const updated: string[] = [];
  const entities = {
    PecaConteudo: {
      filter: async () => pieces,
      update: async (id: string, patch: Record<string, any>) => {
        updated.push(id);
        Object.assign(pieces.find((piece) => piece.id === id), patch);
      },
    },
    RoteiroGeracao: { filter: async () => [generation] },
    ConversaIA: { get: async () => ({
      id: conversationId, empresa_id: empresaId, cliente_id: clientId,
      ciclo_mensal_id: cycleId, tipo: "roteiro",
    }) },
    MensagemIA: { filter: async () => [
      { id: "assistant-1", ordem: 1, role: "assistant" },
      { id: "marker", ordem: 2, role: "system",
        conteudo: "__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:" + JSON.stringify({
          sourceMessageId: "assistant-1", videos: revised,
        }) },
    ] },
  };
  return { empresaId, cycleId, clientId, generation, entities, pieces, old, revised, updated };
}

Deno.test("aprovacao do cliente atualiza somente o ultimo Reel modificado", async () => {
  const state = scenario();
  const done = await syncSelectiveApprovedRoteiros(state);
  equal(done.pending, 0);
  equal(state.pieces.slice(0,7).map((piece) => piece.tema_titulo), state.old.slice(0,7).map((video) => video.titulo));
  equal(state.pieces.slice(0,7).map((piece) => piece.legenda_pronta), state.old.slice(0,7).map((video) => video.legenda));
  equal(state.pieces.slice(0,7).map((piece) => JSON.parse(piece.roteiros_ia).ideias[0]), state.old.slice(0,7));
  equal(state.pieces[7].tema_titulo, "Último Reel substituído");
  equal(state.pieces[7].legenda_pronta, "Legenda aprovada e revisada");
  equal(JSON.parse(state.pieces[7].roteiros_ia).ideias[0], state.revised[7]);
  equal(state.pieces[7].status_da_peca, "producao");
  equal(state.pieces.length, 8);
  const replay = await syncSelectiveApprovedRoteiros(state);
  equal(replay.updated, 0);
});

Deno.test("altera apenas a cena do ultimo Reel mesmo sem trocar titulo e legenda", async () => {
  const state = scenario();
  const original = JSON.parse(state.pieces[7].roteiros_ia).ideias[0];
  original.takes = [{ imagem: "Balcão da loja", fala: "Texto antigo", tempo: "5s" }];
  state.pieces[7].roteiros_ia = JSON.stringify({ status: "roteiros_gerados", ideias: [original] });
  const latest = JSON.parse(state.entities.MensagemIA.filter ? "{}" : "{}");
  const next = state.old.map((video) => ({ ...video }));
  next[7].takes = [{ imagem: "Balcão da loja", fala: "Texto novo", tempo: "5s" }];
  state.entities.MensagemIA.filter = async () => [
    { id: "assistant-1", ordem: 1, role: "assistant" },
    { id: "marker", ordem: 2, role: "system",
      conteudo: "__NEXTOS_ROTEIRO_PACKAGE_APPROVED__:" + JSON.stringify({
        sourceMessageId: "assistant-1", videos: next,
      }) },
  ];
  const result = await syncSelectiveApprovedRoteiros(state);
  eqPlaceholder:
  equal(result.pending, 0);
  equal(JSON.parse(state.pieces[7].roteiros_ia).ideias[0].takes[0].fala, "Texto novo");
  equal(state.pieces[7].tema_titulo, state.old[7].titulo);
  equal(state.pieces[7].legenda_pronta, state.old[7].legenda);
});

Deno.test("novo PDF aguardando aprovacao no Portal nao altera entregaveis", async () => {
  const state = scenario();
  state.generation.aprovacao_cliente_status = "aguardando_cliente";
  const result = await syncSelectiveApprovedRoteiros(state);
  equal(result.updated, 0);
  equal(state.updated, []);
  equal(state.pieces[7].tema_titulo, state.old[7].titulo);
});

Deno.test("Reel com vídeo final enviado mantém texto original e recebe aviso", async () => {
  const state = scenario();
  state.pieces[7].link_do_arquivo = "https://drive.test/final-8";
  const result = await syncSelectiveApprovedRoteiros(state);
  equal(result.pending, 1);
  equal(state.pieces[7].tema_titulo, state.old[7].titulo);
  equal(state.pieces[7].legenda_pronta, state.old[7].legenda);
  equal(state.pieces[7].link_do_arquivo, "https://drive.test/final-8");
  equal((state.pieces[7] as any).roteiro_revisao_pendente, true);
  const replay = await syncSelectiveApprovedRoteiros(state);
  equal(replay.pending, 1);
});

Deno.test("edição manual anterior bloqueia substituicao automatica seletiva", async () => {
  const state = scenario();
  state.pieces[7].tema_titulo = "Título editado manualmente";
  const result = await syncSelectiveApprovedRoteiros(state);
  equal(result.pending, 1);
  equal(state.pieces[7].tema_titulo, "Título editado manualmente");
  equal(state.pieces[7].legenda_pronta, state.old[7].legenda);
});

Deno.test("não sincroniza roteiro com cliente/empresa divergente", async () => {
  const state = scenario();
  state.pieces[7].cliente_id = "outro-cliente";
  const result = await syncSelectiveApprovedRoteiros(state);
  equal(state.pieces[7].tema_titulo, state.old[7].titulo);
  equal(result.pending, 0);
});
