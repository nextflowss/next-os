// @ts-nocheck
import { authorizedDataService } from "@/services/access/access.service";
import { arquivarProdutoOferta, atualizarProdutoOferta, criarProdutoOferta } from "@/commands/catalogo/catalogo.commands";
import { atualizarCiclo, criarCiclo } from "@/commands/ciclos/ciclo.commands";
import { atualizarCliente } from "@/commands/clientes/cliente.commands";
import { arquivarRegistroFinanceiro, atualizarRegistroFinanceiro, criarRegistroFinanceiro } from "@/commands/financeiro/financeiro.commands";
import { arquivarPeca, criarPeca } from "@/commands/producao/peca.commands";
import { arquivarTarefa, criarTarefa } from "@/commands/producao/tarefa.commands";
import { DEFAULT_CATALOG_ITEMS, LEGACY_CATALOG_SLUGS_BY_TARGET, REMOVED_CATALOG_SLUGS } from "@/lib/next-os-constants";
import { unwrapCommandResult } from "@/services/core/command-result";
import { driveService } from "@/services/drive/drive.service";
import { productionStateService } from "@/services/producao/production-state.service";
import { safeErrorLog } from "@/lib/safe-error";

export const DEFAULT_MONTHLY_TASK_TEMPLATES = [
  { titulo: "Onboarding do mês + coleta de pautas", tipo: "onboarding", ordem: 1 },
  { titulo: "Planejamento do mês (pilares + calendário)", tipo: "planejamento", ordem: 2 },
  { titulo: "Roteiros dos 4 vídeos (lote)", tipo: "roteiro", ordem: 3 },
  { titulo: "Agendar gravação (data/hora/lista de takes)", tipo: "gravacao", ordem: 4 },
  { titulo: "Edição dos 4 vídeos + capas/legendas", tipo: "edicao", ordem: 5 },
  { titulo: "Revisão interna (padrão Next)", tipo: "revisao", ordem: 6 },
  { titulo: "Enviar para aprovação do cliente (SLA 24h)", tipo: "aprovacao", ordem: 7 },
  { titulo: "Agendar/Postar (SLA 48h se sem resposta)", tipo: "publicacao", ordem: 8 },
];

export function formatCurrencyBRL(value) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  }).format(Number(value || 0));
}

export function getCurrentMonthRef() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function getLastDayOfMonth(monthRef = getCurrentMonthRef()) {
  const [year, month] = monthRef.split("-").map(Number);
  if (!year || !month) return "";
  return new Date(year, month, 0).toISOString().slice(0, 10);
}

export function humanMonthRef(monthRef) {
  if (!monthRef) return "—";
  const [year, month] = monthRef.split("-").map(Number);
  if (!year || !month) return monthRef;
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

export function daysBetween(dateA, dateB = new Date()) {
  if (!dateA) return null;
  const target = new Date(`${dateA}T12:00:00`);
  const base = dateB instanceof Date ? new Date(dateB) : new Date(`${dateB}T12:00:00`);
  return Math.ceil((target - base) / 86400000);
}

export function normalizeTaskTemplates(qtdVideos = 4) {
  return DEFAULT_MONTHLY_TASK_TEMPLATES.map((template) => {
    const title = template.titulo.replaceAll("4 vídeos", `${qtdVideos || 4} vídeos`);
    return { ...template, titulo: title };
  });
}

export function deriveCycleHealth({ percentual = 0, dueDate, status }) {
  if (status === "concluido") return "otimo";
  const days = daysBetween(dueDate);
  if (days !== null && days < 0 && percentual < 100) return "critico";
  if (days !== null && days <= 3 && percentual < 70) return "critico";
  if (days !== null && days <= 7 && percentual < 85) return "atencao";
  return percentual >= 80 ? "bom" : "bom";
}

export function deriveCycleStatus({ percentual = 0, dueDate }) {
  const days = daysBetween(dueDate);
  if (percentual >= 100) return "concluido";
  if (days !== null && days < 0) return "atrasado";
  if (percentual <= 0) return "planejamento";
  if (percentual >= 85) return "aprovacao";
  if (percentual >= 60) return "revisao";
  return "em_andamento";
}

export function deriveFinancialHealth({ status, daysToDue }) {
  if (status === "pago") return "em_dia";
  if (daysToDue === null || daysToDue === undefined) return "atencao";
  if (daysToDue < -15) return "inadimplente";
  if (daysToDue < 0) return "atrasado";
  if (daysToDue <= 5) return "atencao";
  return "em_dia";
}

export function formatContractCode(sequence) {
  return String(sequence).padStart(4, "0");
}

// Normaliza código antigo "CONTRATO 0026" → "0026"
export function normalizeContractCode(code = "") {
  const current = String(code || "").trim().toUpperCase();
  if (/^CTR-\d{4}-[A-Z0-9]{8}$/.test(current)) return current;
  const match = String(code).match(/(\d+)/);
  if (!match) return code;
  return String(Number(match[1])).padStart(4, "0");
}

export function extractContractSequence(code = "") {
  const match = String(code).match(/(\d{1,})/);
  return match ? Number(match[1]) : 0;
}

export async function getNextContractCode() {
  const year = new Date().getFullYear();
  const source = globalThis.crypto?.randomUUID?.()
    || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const token = source.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase().padEnd(8, "0");
  return `CTR-${year}-${token}`;
}

export function inferClientStatusFromContracts(contracts = []) {
  if (!contracts.length) return "lead";
  if (contracts.some((item) => item.status_contrato === "ativo")) return "ativo";
  if (contracts.some((item) => item.status_contrato === "pausado")) return "pausado";
  if (contracts.every((item) => item.status_contrato === "encerrado")) return "encerrado";
  return "lead";
}

export async function syncClientStatusById(clientId) {
  if (!clientId) return null;
  const [clients, contracts] = await Promise.all([
    authorizedDataService.listResource("Cliente", "-created_date"),
    authorizedDataService.listResource("Contrato", "-created_date"),
  ]);
  const client = clients.find((item) => item.id === clientId);
  if (!client) return null;
  const relatedContracts = contracts.filter((item) => item.cliente_id === clientId);
  const inferredStatus = inferClientStatusFromContracts(relatedContracts);
  if (client.status === inferredStatus) return client;
  return unwrapCommandResult(await atualizarCliente(clientId, { status: inferredStatus }));
}

export async function syncCycleMetrics(cycleId) {
  if (!cycleId) return null;
  await productionStateService.recalculateCycleGraph(cycleId, { reason: "legacy_cycle_sync_entrypoint" });
  return authorizedDataService.getRecord("CicloMensal", cycleId);
}

// ── Helper: adiciona N dias corridos a uma data ISO (YYYY-MM-DD) ──────────
export function addDays(dateIso, days) {
  if (!dateIso) return "";
  const d = new Date(`${dateIso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

// ── Helper: monta parcelas conforme a linha do produto ────────────────────
// duracaoMeses: quando chamado por ciclo = 1 (comportamento original preservado)
// quando chamado por contrato = duracao_minima_meses (gera todas as parcelas)
export function buildFinancialInstallments({ contract, product, client, cycle, monthRef, duracaoMeses = 1 }) {
  const tipoContrato = product?.tipo_contrato || "recorrencia";
  const valorBase = Number(contract?.valor_mensal || product?.preco || 0);
  const dataInicio = contract?.data_inicio || "";
  const dataFim = contract?.data_fim || "";
  const nomeCliente = client?.nome || cycle?.nome_ciclo || "";
  const ref = monthRef || getCurrentMonthRef();

  const base = {
    ciclo_mensal_id: cycle?.id || "",
    cliente_id: client?.id || cycle?.cliente_id || "",
    contrato_id: contract?.id || "",
    plano: product?.nome_produto || contract?.nome_contrato || "",
    renovacao: Boolean(contract?.renovacao),
    verba_anuncio: Number(contract?.verba_anuncio || 0),
    status_pagamento: "pendente",
  };

  // ── RECORRÊNCIA / ASSINATURA: 2 cobranças por mês (50% + 50%) ──────────
  if (tipoContrato === "recorrencia" || tipoContrato === "assinatura") {
    const metade1 = Math.round(valorBase * 50) / 100;
    const metade2 = valorBase - metade1;
    const installments = [];
    for (let m = 0; m < duracaoMeses; m++) {
      const mesInicio = addDays(dataInicio, m * 30);
      const mesRef = mesInicio.slice(0, 7);
      installments.push({
        ...base,
        registro_financeiro: `Parcela 1/2 - Assinatura ${mesRef} - ${nomeCliente}`,
        valor_mensal: metade1,
        // verba de anúncio apenas na 1ª parcela do 1º mês
        total_previsto: metade1 + (m === 0 ? base.verba_anuncio : 0),
        data_vencimento: mesInicio,
      });
      installments.push({
        ...base,
        registro_financeiro: `Parcela 2/2 - Assinatura ${mesRef} - ${nomeCliente}`,
        valor_mensal: metade2,
        total_previsto: metade2,
        data_vencimento: addDays(mesInicio, 15),
      });
    }
    return installments;
  }

  // ── PROJETO: 50% no ato + 50% na data final ────────────────────────────
  if (tipoContrato === "projeto") {
    const metade1 = Math.round(valorBase * 50) / 100;
    const metade2 = valorBase - metade1;
    // Se não houver data final, usa 30 dias como fallback
    const vencimento2 = dataFim || addDays(dataInicio, 30);
    return [
      {
        ...base,
        registro_financeiro: `Entrada 50% - Projeto ${nomeCliente}`,
        valor_mensal: metade1,
        total_previsto: metade1,
        data_vencimento: dataInicio,
      },
      {
        ...base,
        registro_financeiro: `Entrega final 50% - Projeto ${nomeCliente}`,
        valor_mensal: metade2,
        total_previsto: metade2,
        data_vencimento: vencimento2,
      },
    ];
  }

  // ── ONE-DEMAND: pagamento integral no ato ────────────────────────────────
  return [
    {
      ...base,
      registro_financeiro: `Pagamento integral - One-demand ${nomeCliente}`,
      valor_mensal: valorBase,
      total_previsto: valorBase + base.verba_anuncio,
      data_vencimento: dataInicio,
    },
  ];
}

export async function syncFinancialRecord(recordId) {
  if (!recordId) return null;
  const records = await authorizedDataService.listResource("Financeiro", "-created_date");
  const record = records.find((item) => item.id === recordId);
  if (!record) return null;
  const daysToDue = daysBetween(record.data_vencimento);
  const status =
    record.status_pagamento === "pago"
      ? "pago"
      : daysToDue !== null && daysToDue < 0
        ? "atrasado"
        : record.status_pagamento || "pendente";
  const saude = deriveFinancialHealth({ status, daysToDue });
  return unwrapCommandResult(await atualizarRegistroFinanceiro(recordId, {
    dias_para_vencer: daysToDue,
    status_pagamento: status,
    saude_financeira: saude,
    total_previsto: Number(record.valor_mensal || 0) + Number(record.verba_anuncio || 0),
  }));
}

// ── Gera/atualiza o cronograma financeiro completo de um contrato ─────────
// Chamado ao criar contrato novo. Não vincula a ciclo (ciclo_mensal_id vazio).
export async function createFinancialScheduleForContract({ contract, client, product }) {
  const duracaoMeses = Number(contract.duracao_minima_meses || 1);
  const installments = buildFinancialInstallments({ contract, product, client, duracaoMeses });

  const allRecords = await authorizedDataService.listResource("Financeiro", "-created_date");
  // Registros do contrato sem vínculo de ciclo
  const existing = allRecords.filter((r) => r.contrato_id === contract.id && !r.ciclo_mensal_id);

  for (let i = 0; i < installments.length; i++) {
    let record;
    if (existing[i]) {
      record = unwrapCommandResult(await atualizarRegistroFinanceiro(existing[i].id, installments[i]));
    } else {
      record = unwrapCommandResult(await criarRegistroFinanceiro(installments[i]));
    }
    await syncFinancialRecord(record.id);
  }

  // Remove excedentes se houver
  if (existing.length > installments.length) {
    const extras = existing.slice(installments.length);
    await Promise.allSettled(extras.map(async (r) => {
      unwrapCommandResult(await arquivarRegistroFinanceiro(r.id, "Registro excedente substituÃ­do pela sincronizaÃ§Ã£o."));
    }));
  }
}

export async function upsertFinancialForCycle({ cycle, contract, client, product }) {
  const allRecords = await authorizedDataService.listResource("Financeiro", "-created_date");
  // Todos os registros já existentes para este ciclo
  const existingForCycle = allRecords.filter((item) => item.ciclo_mensal_id === cycle.id);

  const monthRef = cycle.mes_referencia || getCurrentMonthRef();
  const installments = buildFinancialInstallments({ contract, product, client, cycle, monthRef });

  const results = [];

  for (let i = 0; i < installments.length; i++) {
    const payload = installments[i];
    const existing = existingForCycle[i]; // match por posição para não duplicar
    let record;
    if (existing) {
      record = unwrapCommandResult(await atualizarRegistroFinanceiro(existing.id, payload));
    } else {
      record = unwrapCommandResult(await criarRegistroFinanceiro(payload));
    }
    await syncFinancialRecord(record.id);
    results.push(record);
  }

  // Se havia mais registros antigos do que as novas parcelas, remover os excedentes
  if (existingForCycle.length > installments.length) {
    const extras = existingForCycle.slice(installments.length);
    await Promise.allSettled(extras.map(async (r) => {
      unwrapCommandResult(await arquivarRegistroFinanceiro(r.id, "Registro excedente substituÃ­do pela sincronizaÃ§Ã£o."));
    }));
  }

  return results;
}

export async function createTasksForCycle({ cycle, product, overwrite = false, assignmentsByType = {} }) {
  const allTasks = await authorizedDataService.listResource("Tarefa", "ordem");
  const existing = allTasks.filter((task) => task.ciclo_mensal_id === cycle.id);

  if (existing.length > 0 && !overwrite) {
    await syncCycleMetrics(cycle.id);
    return existing;
  }

  if (existing.length > 0 && overwrite) {
    await Promise.allSettled(existing.map(async (task) => {
      unwrapCommandResult(await arquivarTarefa(task.id, "Tarefa substituÃ­da pela recriaÃ§Ã£o do ciclo."));
    }));
  }

  const templates = normalizeTaskTemplates(product?.qtd_videos || 4);
  const tasks = [];

  for (const template of templates) {
    const responsibleId = String(assignmentsByType[template.tipo] || cycle.responsavel_id || "").trim();
    if (!responsibleId) throw new Error(`Selecione o responsável para tarefas do tipo ${template.tipo}.`);
    const task = unwrapCommandResult(await criarTarefa({
      titulo: template.titulo,
      ciclo_mensal_id: cycle.id,
      cliente_id: cycle.cliente_id,
      concluida: false,
      ordem: template.ordem,
      prazo: cycle.prazo_do_mes || "",
      prioridade: template.ordem >= 7 ? "alta" : "normal",
      produto: product?.nome_produto || "",
      responsavel_id: responsibleId,
      status: "pendente",
      tipo: template.tipo,
      checklist: "",
    }, { deferProductionSync: true }));
    tasks.push(task);
  }

  await syncCycleMetrics(cycle.id);
  return tasks;
}

export async function createPiecesForCycle({ cycle, product, overwrite = false }) {
  const allPieces = await authorizedDataService.listResource("PecaConteudo", "ordem_da_peca");
  const existing = allPieces.filter((piece) => piece.ciclo_mensal_id === cycle.id);

  if (existing.length > 0 && !overwrite) return existing;
  if (existing.length > 0 && overwrite) {
    await Promise.allSettled(existing.map(async (piece) => {
      unwrapCommandResult(await arquivarPeca(piece.id, "PeÃ§a substituÃ­da pela recriaÃ§Ã£o do ciclo."));
    }));
  }

  const slug = product?.slug || "";
  const temTrafego = Boolean(product?.tem_trafego);
  const qtdVideos = Number(product?.qtd_videos || 0);

  // Determinar quais entregas gerar conforme o plano
  const isEssentials = slug.includes("essentials");
  const isGrowthCore = slug.includes("growth-core");
  // Essentials: só vídeos, sem story, sem consultoria
  // Growth Core+: vídeos + story sazonal
  // Planos com tráfego: vídeos + story + consultoria
  const gerarStory = !isEssentials && (isGrowthCore || temTrafego || slug.includes("growth"));
  const gerarConsultoria = temTrafego;

  const baseProps = {
    canal: "Instagram",
    ciclo_mensal_id: cycle.id,
    cliente_id: cycle.cliente_id,
    legenda_pronta: "",
    link_do_arquivo: "",
    prazo: cycle.prazo_do_mes || "",
    produto: product?.nome_produto || "",
    publicado: false,
    responsavel_id: cycle.responsavel_id || "",
    status_da_peca: "briefing",
    tema_titulo: "",
  };

  const pieces = [];
  let ordem = 1;

  // Peça principal de vídeos
  if (qtdVideos > 0) {
    const piece = unwrapCommandResult(await criarPeca({
      ...baseProps,
      nome_peca: `Criar ${qtdVideos} vídeos`,
      ordem_da_peca: ordem++,
      tipo_de_peca: qtdVideos > 1 ? "reels" : "video_curto",
    }, { deferProductionSync: true }));
    pieces.push(piece);
  }

  // Story sazonal (sem quantidade de vídeo)
  if (gerarStory) {
    const piece = unwrapCommandResult(await criarPeca({
      ...baseProps,
      nome_peca: "Criar story sazonal",
      ordem_da_peca: ordem++,
      tipo_de_peca: "stories",
    }, { deferProductionSync: true }));
    pieces.push(piece);
  }

  // Elaborar consultoria (apenas para planos com tráfego pago)
  if (gerarConsultoria) {
    const piece = unwrapCommandResult(await criarPeca({
      ...baseProps,
      nome_peca: "Elaborar consultoria",
      ordem_da_peca: ordem++,
      tipo_de_peca: "outro",
    }, { deferProductionSync: true }));
    pieces.push(piece);
  }

  // Fallback: se nenhuma peça foi gerada
  if (pieces.length === 0) {
    const piece = unwrapCommandResult(await criarPeca({
      ...baseProps,
      nome_peca: "Criar conteúdo do mês",
      ordem_da_peca: 1,
      tipo_de_peca: "outro",
    }, { deferProductionSync: true }));
    pieces.push(piece);
  }

  return pieces;
}

export async function createCycleFlowFromContract({ contractId, monthRef = getCurrentMonthRef(), dueDate, overwriteTasks = false, operationalOnly = false, responsavelId = "", taskAssignments = {} }) {
  if (!contractId) throw new Error("Selecione um contrato para abrir o ciclo.");

  const [contracts, clients, products, allCycles] = await Promise.all([
    authorizedDataService.listResource("Contrato", "-created_date"),
    authorizedDataService.listResource("Cliente", "-created_date"),
    authorizedDataService.listResource("Catalogo", "-created_date"),
    authorizedDataService.listResource("CicloMensal", "-created_date"),
  ]);

  const contract = contracts.find((item) => item.id === contractId);
  if (!contract) throw new Error("Contrato não encontrado.");
  const client = clients.find((item) => item.id === contract.cliente_id);
  const product = products.find((item) => item.id === contract.produto_catalogo_id);
  const existing = allCycles.find((item) => item.contrato_id === contractId && item.mes_referencia === monthRef);
  const cyclePayload = {
    nome_ciclo: `Ciclo ${monthRef} - ${client?.nome || contract.nome_contrato}`,
    contrato_id: contract.id,
    mes_referencia: monthRef,
    prazo_do_mes: dueDate || getLastDayOfMonth(monthRef),
    observacoes_pendencias: contract.observacoes || "",
    responsavel_id: responsavelId || existing?.responsavel_id || "",
    ...(!operationalOnly ? {
      cliente_id: contract.cliente_id,
      produto_id: contract.produto_catalogo_id || "",
    } : {}),
  };

  let cycle = existing;
  if (existing) {
    cycle = unwrapCommandResult(await atualizarCiclo(existing.id, cyclePayload, { deferProductionSync: true }));
  } else {
    cycle = unwrapCommandResult(await criarCiclo({
      ...cyclePayload,
      status_do_ciclo: "planejamento",
      saude_do_ciclo: "bom",
      percentual_do_ciclo: 0,
      total_tarefas: 0,
      tarefas_concluidas: 0,
    }, { deferProductionSync: true }));
  }

  await createTasksForCycle({ cycle, product, overwrite: overwriteTasks, assignmentsByType: taskAssignments });
  await createPiecesForCycle({ cycle, product, overwrite: overwriteTasks });
  await upsertFinancialForCycle({ cycle, contract, client, product });
  cycle = await syncCycleMetrics(cycle.id);
  if (client?.id) await syncClientStatusById(client.id);

  let driveResult = null;
  let driveWarning = null;
  try {
    driveResult = await driveService.ensureClientStructure({
      clienteId: cycle.cliente_id,
      cicloId: cycle.id,
      mesReferencia: cycle.mes_referencia,
    });
    if (driveResult?.ciclo) cycle = { ...cycle, ...driveResult.ciclo };
  } catch (error) {
    driveWarning = {
      code: error?.code || "DRIVE_STRUCTURE_FAILED",
      message: error?.message || "O ciclo foi salvo, mas a estrutura do Drive não pôde ser criada.",
    };
  }

  return { cycle, contract, client, product, existed: Boolean(existing), driveResult, driveWarning };
}

export async function seedCatalogDefaults() {
  const currentItems = await authorizedDataService.listResource("Catalogo", "-created_date");
  const removed = [];

  // Remove registros antigos que não devem mais existir no catálogo interno.
  // Isso evita que pacotes desativados voltem a aparecer quando sincronizar.
  for (const item of currentItems) {
    const key = item.slug || item.nome_produto;
    if (REMOVED_CATALOG_SLUGS.includes(key) && item.arquivado !== true) {
      try {
        unwrapCommandResult(await arquivarProdutoOferta(item.id, "Item removido da lista padrão do catálogo."));
        removed.push(item);
      } catch (error) {
        console.warn("Falha ao arquivar item antigo do catalogo", {
          item_id: String(item?.id || ""),
          ...safeErrorLog(error, "Arquivamento de item legado indisponivel."),
        });
        unwrapCommandResult(await atualizarProdutoOferta(item.id, { status: "inativo", visivel_no_site: false }));
      }
    }
  }

  const refreshedItems = await authorizedDataService.listResource("Catalogo", "-created_date");
  const bySlug = new Map(refreshedItems.map((item) => [item.slug || item.nome_produto, item]));
  const created = [];
  const updated = [];

  for (const item of DEFAULT_CATALOG_ITEMS) {
    const legacySlugs = LEGACY_CATALOG_SLUGS_BY_TARGET[item.slug] || [];
    const existing =
      bySlug.get(item.slug) ||
      legacySlugs.map((slug) => bySlug.get(slug)).find(Boolean) ||
      refreshedItems.find((current) => current.nome_produto === item.nome_produto);

    if (existing) {
      updated.push(unwrapCommandResult(await atualizarProdutoOferta(existing.id, item)));
    } else {
      created.push(unwrapCommandResult(await criarProdutoOferta(item)));
    }
  }

  return { created, updated, removed };
}

export async function resolveNextOSData() {
  const [clientes, contratos, catalogo, ciclos, tarefas, financeiro, pecas, trabalhos] = await Promise.all([
    authorizedDataService.listResource("Cliente", "-created_date"),
    authorizedDataService.listResource("Contrato", "-created_date"),
    authorizedDataService.listResource("Catalogo", "-created_date"),
    authorizedDataService.listResource("CicloMensal", "-created_date"),
    authorizedDataService.listResource("Tarefa", "ordem"),
    authorizedDataService.listResource("Financeiro", "-created_date"),
    authorizedDataService.listResource("PecaConteudo", "-created_date"),
    authorizedDataService.listResource("Trabalho", "-created_date"),
  ]);

  return {
    clientes: clientes.filter((item) => item.arquivado !== true),
    contratos: contratos.filter((item) => item.arquivado !== true),
    catalogo: catalogo.filter((item) => item.arquivado !== true),
    ciclos: ciclos.filter((item) => item.arquivado !== true),
    tarefas: tarefas.filter((item) => item.arquivado !== true),
    financeiro: financeiro.filter((item) => item.arquivado !== true),
    pecas: pecas.filter((item) => item.arquivado !== true),
    trabalhos: trabalhos.filter((item) => item.arquivado !== true),
  };
}
