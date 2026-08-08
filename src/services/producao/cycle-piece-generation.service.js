import { criarPeca } from "@/commands/producao/peca.commands";
import { authorizedDataService } from "@/services/access/access.service";
import { unwrapCommandResult } from "@/services/core/command-result";

export function buildCyclePieceBlueprints(product) {
  if (!product) return [];
  const pieces = [];
  const addMany = (quantity, prefix, type) => {
    for (let index = 1; index <= Number(quantity || 0); index += 1) {
      pieces.push({
        nome_peca: `${prefix} ${String(index).padStart(2, "0")}`,
        tipo_de_peca: type,
      });
    }
  };

  addMany(product.qtd_videos, "Vídeo", Number(product.qtd_videos || 0) === 1 ? "video_curto" : "reels");
  addMany(product.qtd_cards, "Card", "carrossel");
  addMany(product.qtd_artes_ia, "Arte", "arte_estatica");
  addMany(product.qtd_stories, "Story", "stories");

  if (product.inclui_story_sazonal) pieces.push({ nome_peca: "Story sazonal", tipo_de_peca: "stories" });
  if (product.tem_trafego) pieces.push({ nome_peca: "Consultoria de campanha / Planejamento de tráfego", tipo_de_peca: "outro" });
  addMany(product.qtd_pecas_extras, "Peça extra", "outro");

  return pieces;
}

export async function ensurePiecesForCycle({ cycle, product, responsibleId = "", initialStatus = "producao" }) {
  if (!cycle?.id) throw new Error("Ciclo não informado para gerar as peças.");
  const blueprints = buildCyclePieceBlueprints(product);
  if (blueprints.length === 0) {
    return { created: [], skipped: 0, warning: "O produto do ciclo não possui entregáveis configurados para gerar peças." };
  }

  const existing = await authorizedDataService.listRelatedRecords("PecaConteudo", "ciclo_mensal_id", cycle.id, "ordem_da_peca");
  const active = existing.filter((piece) => piece.arquivado !== true);
  const existingNames = new Set(active.map((piece) => String(piece.nome_peca || "").trim().toLowerCase()));
  const nextOrder = active.reduce((maximum, piece) => Math.max(maximum, Number(piece.ordem_da_peca || 0)), 0) + 1;
  const owner = String(responsibleId || cycle.responsavel_id || "").trim();
  if (!owner) throw new Error("Defina o responsável operacional antes de iniciar a edição.");

  const created = [];
  let skipped = 0;
  for (let index = 0; index < blueprints.length; index += 1) {
    const blueprint = blueprints[index];
    const key = blueprint.nome_peca.trim().toLowerCase();
    if (existingNames.has(key)) {
      skipped += 1;
      continue;
    }
    const result = await criarPeca({
      nome_peca: blueprint.nome_peca,
      tipo_de_peca: blueprint.tipo_de_peca,
      status_da_peca: initialStatus,
      ciclo_mensal_id: cycle.id,
      cliente_id: cycle.cliente_id,
      prazo: cycle.prazo_do_mes || "",
      produto: product?.nome_produto || "",
      responsavel_id: owner,
      publicado: false,
      ordem_da_peca: nextOrder + index,
      canal: "Instagram",
      tema_titulo: "",
      legenda_pronta: "",
      link_do_arquivo: "",
    }, { deferProductionSync: true });
    created.push(unwrapCommandResult(result));
    existingNames.add(key);
  }

  return { created, skipped, warning: "" };
}

export async function ensureEditingPiecesForTask(task) {
  if (task?.tipo !== "edicao" || task?.status !== "em_andamento" || task?.peca_conteudo_id) {
    return { created: [], skipped: 0, warning: "" };
  }
  const cycle = await authorizedDataService.getRecord("CicloMensal", task.ciclo_mensal_id);
  if (!cycle) throw new Error("Ciclo da tarefa de edição não encontrado.");
  const product = cycle.produto_id
    ? await authorizedDataService.getRecord("Catalogo", cycle.produto_id)
    : null;
  if (!product) {
    return { created: [], skipped: 0, warning: "A edição foi iniciada, mas o ciclo não possui produto configurado para gerar peças automaticamente." };
  }
  return ensurePiecesForCycle({
    cycle,
    product,
    responsibleId: task.responsavel_id || cycle.responsavel_id,
    initialStatus: "producao",
  });
}
