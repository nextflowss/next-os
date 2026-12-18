// @ts-nocheck
import { appParams } from "@/lib/app-params";
import { authorizedDataService } from "@/services/access/access.service";
import { arquivarProdutoOferta, atualizarProdutoOferta, criarProdutoOferta } from "@/commands/catalogo/catalogo.commands";
import { atualizarCiclo, criarCiclo } from "@/commands/ciclos/ciclo.commands";
import { atualizarCliente } from "@/commands/clientes/cliente.commands";
import { atualizarRegistroFinanceiro, criarRegistroFinanceiro } from "@/commands/financeiro/financeiro.commands";
import { arquivarPeca, criarPeca } from "@/commands/producao/peca.commands";
import { arquivarTarefa, atualizarTarefa, criarTarefa } from "@/commands/producao/tarefa.commands";
import { DEFAULT_CATALOG_ITEMS, LEGACY_CATALOG_SLUGS_BY_TARGET, REMOVED_CATALOG_SLUGS } from "@/lib/next-os-constants";
import { unwrapCommandResult } from "@/services/core/command-result";
import { driveService } from "@/services/drive/drive.service";
import { productionStateService } from "@/services/producao/production-state.service";
import { safeErrorLog } from "@/lib/safe-error";
import { buildContractFinancialSchedule, isSameContractScheduleInstallment } from "@/services/contratos/contract-financial-schedule";
import { contractCyclePeriodForDate, contractCyclePeriodForMonth, cycleNameForPeriod, paymentDueDateAfterPeriod, validateOperationalCycleDates } from "@/services/contratos/contract-cycle-period";

export const DEFAULT_MONTHLY_TASK_TEMPLATES = [
  { titulo: "Coletar briefing do período", tipo: "briefing", ordem: 1 },
  { titulo: "Definir pautas e plano de conteúdo", tipo: "planejamento", ordem: 2 },
  { titulo: "Criar roteiros dos 4 vídeos no Roteiros IA", tipo: "roteiro", ordem: 3 },
  { titulo: "Agendar gravação", tipo: "gravacao", ordem: 4 },
  { titulo: "Gravar, selecionar e enviar materiais para edição", tipo: "gravacao", ordem: 5 },
  { titulo: "Editar conteúdos do período", tipo: "edicao", ordem: 6 },
  { titulo: "Agendar publicações", tipo: "publicacao", ordem: 7 },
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

export function normalizeTaskTemplates(productOrCount = 4) {
  const qtdVideos = typeof productOrCount === "object"
    ? (Array.isArray(productOrCount?.entregaveis)
      ? productOrCount.entregaveis
          .filter((item) => ["reels", "video_curto", "video_institucional"].includes(item?.tipo))
          .reduce((total, item) => total + Number(item?.quantidade || 0), 0)
      : Number(productOrCount?.qtd_videos || 0))
    : Number(productOrCount || 0);
  const videoCount = qtdVideos || 4;
  return DEFAULT_MONTHLY_TASK_TEMPLATES.map((template) => ({
    ...template,
    titulo: template.titulo.replaceAll("4 vídeos", `${videoCount} vídeos`),
  }));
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
  if (/^CTR-\d{8}-\d{9}-[A-Z0-9]{4}$/.test(current)) return current;
  if (/^CTR-\d{4}-[A-Z0-9]{8}$/.test(current)) return current;
  const match = String(code).match(/(\d+)/);
  if (!match) return code;
  return String(Number(match[1])).padStart(4, "0");
}

export function extractContractSequence(code = "") {
  const match = String(code).match(/(\d{1,})/);
  return match ? Number(match[1]) : 0;
}

function padContractCodePart(value, size) {
  return String(value).padStart(size, "0");
}

export function createChronologicalContractCode(now = new Date(), entropy) {
  const date = now instanceof Date ? now : new Date(now);
  const brazilParts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  const day = [brazilParts.year, brazilParts.month, brazilParts.day].join("");
  const time = [
    brazilParts.hour,
    brazilParts.minute,
    brazilParts.second,
    padContractCodePart(date.getUTCMilliseconds(), 3),
  ].join("");
  const source = entropy
    || globalThis.crypto?.randomUUID?.()
    || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const token = source.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase().padEnd(4, "0");
  return `CTR-${day}-${time}-${token}`;
}

export async function getNextContractCode() {
  return createChronologicalContractCode();
}

export function inferClientStatusFromContracts(contracts = []) {
  contracts = contracts.filter(item => item.arquivado !== true);
  if (!contracts.length) return "lead";
  if (contracts.some((item) => item.status_contrato === "ativo")) return "ativo";
  if (contracts.some((item) => item.status_contrato === "pausado")) return "pausado";
  if (contracts.every((item) => item.status_contrato === "encerrado")) return "encerrado";
  return "lead";
}

export function resolveClientStatusAfterContractSync(currentStatus, contracts = []) {
  const normalizedCurrent = ["lead", "ativo", "pausado", "encerrado"].includes(String(currentStatus || ""))
    ? String(currentStatus)
    : "lead";
  const inferredStatus = inferClientStatusFromContracts(contracts);

  // Um contrato em proposta (ou ausência de contrato) não pode rebaixar uma
  // escolha manual já mais avançada feita no CRM. Estados contratuais efetivos
  // continuam podendo promover/atualizar o cliente normalmente.
  if (inferredStatus === "lead" && normalizedCurrent !== "lead") return normalizedCurrent;
  return inferredStatus;
}

export async function syncClientStatusById(clientId) {
  if (!clientId) return null;
  const [client, relatedContracts] = await Promise.all([
    authorizedDataService.getRecord("Cliente", clientId),
    authorizedDataService.listRelatedRecords("Contrato", "cliente_id", clientId, "-created_date"),
  ]);
  if (!client) return null;
  const nextStatus = resolveClientStatusAfterContractSync(client.status, relatedContracts);
  if (client.status === nextStatus) return client;
  return unwrapCommandResult(await (appParams.nativeSession === true
    ? atualizarCliente(clientId, { status: nextStatus }, {}, undefined, client.native_revision)
    : atualizarCliente(clientId, { status: nextStatus })));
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

// Compatibilidade para consumidores existentes; a regra vive no serviço de contrato.
export function buildFinancialInstallments({ contract, client }) {
  return buildContractFinancialSchedule({ contract, client }).installments;
}

export async function syncFinancialRecord(recordId) {
  if (!recordId) return null;
  const record = await authorizedDataService.getRecord("Financeiro", recordId);
  if (!record) return null;
  if (["entrada_avulsa", "saida_avulsa"].includes(String(record.natureza || ""))) return record;
  const daysToDue = daysBetween(record.data_vencimento);
  const contractDerived = record.origem_lancamento === "contrato" || Boolean(record.contrato_id && (Number(record.valor_mensal || 0) > 0 || Number(record.verba_anuncio || 0) > 0));
  const total = contractDerived
    ? Number(record.valor_mensal || 0) + Number(record.verba_anuncio || 0)
    : Number(record.total_previsto || 0);
  const totalBaixado = Math.min(total, Math.max(0, Number(record.total_baixado || (record.status_pagamento === "pago" ? total : 0))));
  const saldoAberto = Math.max(0, Number((total - totalBaixado).toFixed(2)));
  const preservedStatus = ["pago", "cancelado", "parcial"].includes(record.status_pagamento) ? record.status_pagamento : null;
  const status = record.status_pagamento === "cancelado" ? "cancelado" : saldoAberto <= 0.009
    ? "pago"
    : totalBaixado > 0.009
      ? "parcial"
      : preservedStatus
        || (daysToDue !== null && daysToDue < 0 ? "atrasado" : "pendente");
  const saude = status === "cancelado" ? (record.saude_financeira || "em_dia") : deriveFinancialHealth({ status, daysToDue });
  return unwrapCommandResult(await atualizarRegistroFinanceiro(recordId, {
    dias_para_vencer: status === "pago" ? 0 : daysToDue,
    status_pagamento: status,
    saude_financeira: saude,
    total_previsto: total,
    total_baixado: totalBaixado,
    saldo_aberto: saldoAberto,
  }));
}

function prepareFinancialScheduleWrite(installment, current) {
  const daysToDue = daysBetween(installment.data_vencimento);
  const installmentTotal = Number(installment.total_previsto || 0);
  const totalBaixado = Math.min(
    installmentTotal,
    Math.max(0, Number(current?.total_baixado || (current?.status_pagamento === "pago" ? installmentTotal : 0))),
  );
  const saldoAberto = Math.max(0, Number((installmentTotal - totalBaixado).toFixed(2)));
  const preservedStatus = ["pago", "cancelado", "parcial"].includes(current?.status_pagamento)
    ? current.status_pagamento
    : null;
  const status = saldoAberto <= 0.009
    ? "pago"
    : totalBaixado > 0.009
      ? "parcial"
      : preservedStatus
        || (daysToDue !== null && daysToDue < 0 ? "atrasado" : "pendente");
  return {
    ...installment,
    status_pagamento: status,
    total_baixado: totalBaixado,
    saldo_aberto: saldoAberto,
    saude_financeira: deriveFinancialHealth({ status, daysToDue }),
    dias_para_vencer: status === "pago" ? 0 : daysToDue,
    ...(status === "pago" && current?.data_pagamento ? { data_pagamento: current.data_pagamento } : {}),
  };
}

async function runFinancialWritesInBatches(tasks, batchSize = 4) {
  const results = [];
  for (let index = 0; index < tasks.length; index += batchSize) {
    results.push(...await Promise.all(tasks.slice(index, index + batchSize).map((task) => task())));
  }
  return results;
}

// ── Gera/atualiza o cronograma financeiro completo de um contrato ─────────
// Não vincula a ciclo (ciclo_mensal_id vazio). As gravações são feitas em lotes
// pequenos para reduzir a espera sem sobrecarregar a API/auditoria da Base44.
export async function createFinancialScheduleForContract({ contract, client, product, requireAutomatic = false, commandId = "", empresaId = "" }) {
  const schedule = buildContractFinancialSchedule({ contract, client, product });
  if (requireAutomatic && !schedule.automatic) return schedule;
  const reconciliation = await authorizedDataService.reconcileContractFinancialSchedule(
    contract.id,
    schedule.automatic ? schedule.installments : [],
    { manual: !schedule.automatic, ...(commandId ? { commandId } : {}), ...(empresaId ? { empresaId } : {}) },
  );
  const summary = reconciliation?.summary || {};
  return {
    ...schedule,
    created: Number(summary.created || 0),
    updated: Number(summary.kept || 0),
    deleted: Number(summary.deleted || 0),
    preservedPaid: Number(summary.preservedPaid || 0),
    closedPartial: Number(summary.closedPartial || 0),
    settledAmount: Number(summary.settledAmount || 0),
    remainingAmount: Number(summary.remainingAmount || 0),
    manualRequired: summary.manualRequired === true,
  };
}

export async function upsertFinancialForCycle({ cycle, contract, client, product }) {
  const schedule = buildContractFinancialSchedule({ contract, client, product });
  if (!schedule.automatic) return [];
  const allRecords = await authorizedDataService.listRelatedRecords("Financeiro", "contrato_id", contract.id, "-created_date");
  const monthRef = cycle.mes_referencia || getCurrentMonthRef();
  const expectedDueDate = paymentDueDateAfterPeriod(cycle.prazo_do_mes, contract.dia_vencimento);
  const installments = schedule.installments.filter((item) => expectedDueDate
    ? item.data_vencimento === expectedDueDate
    : item.data_vencimento?.slice(0, 7) === monthRef);
  const results = [];

  for (const installment of installments) {
    const payload = { ...installment, ciclo_mensal_id: cycle.id };
    const existing = allRecords.find((item) => (
      item.contrato_id === contract.id
      && isSameContractScheduleInstallment(item, payload)
    ));
    let record;
    if (existing) {
      record = unwrapCommandResult(await atualizarRegistroFinanceiro(existing.id, prepareFinancialScheduleWrite(payload, existing)));
    } else {
      record = unwrapCommandResult(await criarRegistroFinanceiro(prepareFinancialScheduleWrite(payload, null)));
    }
    await syncFinancialRecord(record.id);
    results.push(record);
  }
  return results;
}

export async function createTasksForCycle({ cycle, product, overwrite = false, assignmentsByType = {} }) {
  const existing = await authorizedDataService.listRelatedRecords("Tarefa", "ciclo_mensal_id", cycle.id, "ordem");

  if (existing.length > 0 && !overwrite) {
    const templates = normalizeTaskTemplates(product || 4);
    const current = [...existing];

    // Compatibilidade com ciclos criados antes da etapa explícita de seleção.
    const legacyEditing = current.find((task) => task.tipo === "edicao" && Number(task.ordem || 0) === 6);
    if (legacyEditing) {
      const updated = unwrapCommandResult(await atualizarTarefa(legacyEditing.id, {
        titulo: templates.find((template) => template.tipo === "edicao")?.titulo || legacyEditing.titulo,
        ordem: 7,
      }, { deferProductionSync: true }));
      const index = current.findIndex((task) => task.id === legacyEditing.id);
      if (index >= 0) current[index] = { ...current[index], ...updated };
    }

    for (const template of templates) {
      const alreadyExists = current.some((task) => (
        task.arquivado !== true
        && task.tipo === template.tipo
        && (Number(task.ordem || 0) === Number(template.ordem) || task.titulo === template.titulo)
      ));
      if (alreadyExists) continue;
      const assignment = assignmentsByType[template.tipo];
      const assignedIds = Array.isArray(assignment) ? assignment : assignment ? [assignment] : [];
      const responsibleIds = [...new Set((assignedIds.length ? assignedIds : [cycle.responsavel_id])
        .filter(Boolean)
        .map((id) => String(id).trim())
        .filter(Boolean))];
      const responsibleId = responsibleIds[0] || "";
      if (!responsibleId) throw new Error(`Selecione o responsável para tarefas do tipo ${template.tipo}.`);
      const created = unwrapCommandResult(await criarTarefa({
        titulo: template.titulo,
        ciclo_mensal_id: cycle.id,
        cliente_id: cycle.cliente_id,
        concluida: false,
        ordem: template.ordem,
        prazo: cycle.prazo_do_mes || "",
        prioridade: template.ordem >= 7 ? "alta" : "normal",
        produto: product?.nome_produto || "",
        responsavel_id: responsibleId,
        responsaveis_ids: responsibleIds,
        status: "pendente",
        tipo: template.tipo,
        checklist: "",
      }, { deferProductionSync: true }));
      current.push(created);
    }

    await syncCycleMetrics(cycle.id);
    return current.sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0));
  }

  if (existing.length > 0 && overwrite) {
    await Promise.allSettled(existing.map(async (task) => {
      unwrapCommandResult(await arquivarTarefa(task.id, "Tarefa substituída pela recriação do ciclo."));
    }));
  }

  const templates = normalizeTaskTemplates(product || 4);
  const tasks = [];

  for (const template of templates) {
    const assignment = assignmentsByType[template.tipo];
    const assignedIds = Array.isArray(assignment) ? assignment : assignment ? [assignment] : [];
    const responsibleIds = [...new Set((assignedIds.length ? assignedIds : [cycle.responsavel_id])
      .filter(Boolean)
      .map((id) => String(id).trim())
      .filter(Boolean))];
    const responsibleId = responsibleIds[0] || "";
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
      responsaveis_ids: responsibleIds,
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
  const existing = await authorizedDataService.listRelatedRecords("PecaConteudo", "ciclo_mensal_id", cycle.id, "ordem_da_peca");

  if (existing.length > 0 && !overwrite) return existing;
  if (existing.length > 0 && overwrite) {
    await Promise.allSettled(existing.map(async (piece) => {
      unwrapCommandResult(await arquivarPeca(piece.id, "Entregável substituído pela recriação do ciclo."));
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
    status_da_peca: "producao",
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
      nome_peca: "Criar conteúdo do período",
      ordem_da_peca: 1,
      tipo_de_peca: "outro",
    }, { deferProductionSync: true }));
    pieces.push(piece);
  }

  return pieces;
}

export async function createCycleFlowFromContract({ contractId, monthRef = "", startDate = "", endDate = "", dueDate, allowPeriodOverwrite = false, overwriteTasks = false, operationalOnly = false, responsavelId = "", responsaveisIds = [], taskAssignments = {}, prepareDrive = true, activationHandoff = false }) {
  if (!contractId) throw new Error("Selecione um contrato para abrir o ciclo.");

  const contract = await authorizedDataService.getRecord("Contrato", contractId);
  if (!contract) throw new Error("Contrato não encontrado.");
  if (contract.arquivado === true || (contract.status_contrato !== "ativo" && !(activationHandoff && contract.status_contrato === "proposta"))) throw new Error("Ative o contrato pelo Comercial antes de abrir um ciclo.");
  const [client, product, contractCycles] = await Promise.all([
    authorizedDataService.getRecord("Cliente", contract.cliente_id),
    contract.produto_catalogo_id
      ? authorizedDataService.getRecord("Catalogo", contract.produto_catalogo_id)
      : Promise.resolve(null),
    authorizedDataService.listRelatedRecords("CicloMensal", "contrato_id", contractId, "-created_date"),
  ]);
  if (contract.tipo_valor === "total" || ["avulso", "projeto"].includes(product?.categoria_produto) || ["projeto", "one-demand"].includes(product?.tipo_contrato)) throw new Error("Contrato avulso deve seguir pelo módulo Projetos.");
  // A competencia e um identificador tecnico legado; o periodo visivel e
  // determinado exclusivamente pelas datas reais selecionadas pelo usuario.
  const requestedMonthRef = startDate ? String(startDate).slice(0, 7)
    : monthRef || contractCyclePeriodForDate(contract)?.monthRef || getCurrentMonthRef();
  const period = contractCyclePeriodForMonth(contract, requestedMonthRef);
  const effectiveMonthRef = period?.monthRef || requestedMonthRef;
  const samePeriod = contractCycles.filter((item) => item.mes_referencia === effectiveMonthRef);
  if (samePeriod.length > 1) throw new Error("Existem ciclos duplicados neste período. Concilie antes de continuar.");
  const existing = samePeriod[0];
  if (existing?.arquivado === true) throw new Error("O ciclo deste período está arquivado. Restaure-o antes de continuar.");
  const effectiveStart = startDate || period?.startDate || existing?.periodo_inicio || `${effectiveMonthRef}-01`;
  const effectiveEnd = endDate || period?.endDate || existing?.periodo_fim || getLastDayOfMonth(effectiveMonthRef);
  const dates = validateOperationalCycleDates(
    effectiveStart, effectiveEnd, dueDate || (endDate ? effectiveEnd : existing?.prazo_do_mes || period?.endDate || effectiveEnd),
  );
  const displayPeriod = { startDate: dates.startDate, endDate: dates.endDate };
  // A estrutura atual do Drive ainda organiza uma pasta por competencia.
  // Nao atualizar silenciosamente outro periodo do mesmo mes em "Novo ciclo".
  if (existing && (startDate || endDate) && !allowPeriodOverwrite
    && existing.periodo_inicio && existing.periodo_fim
    && (existing.periodo_inicio !== dates.startDate || existing.periodo_fim !== dates.endDate)) {
    throw new Error("Já existe um ciclo neste mês de início. Abra Editar ciclo para ajustar o período sem misturar as pastas do Drive.");
  }

  const normalizedResponsibleIds = [...new Set((responsaveisIds || []).filter(Boolean))];
  const existingResponsibleIds = Array.isArray(existing?.responsaveis_ids) && existing.responsaveis_ids.length
    ? existing.responsaveis_ids.filter(Boolean)
    : existing?.responsavel_id ? [existing.responsavel_id] : [];
  const finalResponsibleIds = normalizedResponsibleIds.length
    ? normalizedResponsibleIds
    : responsavelId ? [responsavelId] : existingResponsibleIds;
  const cyclePayload = {
    nome_ciclo: existing?.nome_ciclo && !/^Ciclo .+ - /i.test(String(existing.nome_ciclo))
      ? existing.nome_ciclo
      : cycleNameForPeriod(displayPeriod, client?.nome_fantasia || client?.nome || contract.nome_contrato),
    contrato_id: contract.id,
    mes_referencia: dates.monthRef,
    periodo_inicio: dates.startDate,
    periodo_fim: dates.endDate,
    prazo_do_mes: dates.dueDate,
    observacoes_pendencias: contract.observacoes || "",
    responsavel_id: finalResponsibleIds[0] || "",
    responsaveis_ids: finalResponsibleIds,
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

  // Ativação pertence exclusivamente ao fluxo comercial, depois da confirmação financeira e operacional.
  const effectiveContract = contract;

  // O ciclo é somente o handoff Comercial → Operação. Tarefas são geradas
  // manualmente no próprio ciclo; peças nascem quando a edição começa; cobrança
  // é gerada separadamente a partir do contrato.
  cycle = await syncCycleMetrics(cycle.id);

  let driveResult = null;
  let driveWarning = null;
  if (prepareDrive) {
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
  }

  return { cycle, contract: effectiveContract, client, product, existed: Boolean(existing), driveResult, driveWarning, driveDeferred: !prepareDrive };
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
    // A linha recorrente é gerida pelo novo catálogo estruturado (Grow → Growth).
    // O sincronizador legado continua útil apenas para avulsos/projetos e não pode
    // recriar ou sobrescrever planos mensais antigos.
    if (["recorrencia", "assinatura"].includes(item.tipo_contrato)) continue;
    const serviceItem = { ...item, tipo_item: "servico" };
    const legacySlugs = LEGACY_CATALOG_SLUGS_BY_TARGET[item.slug] || [];
    const existing =
      bySlug.get(item.slug) ||
      legacySlugs.map((slug) => bySlug.get(slug)).find(Boolean) ||
      refreshedItems.find((current) => current.nome_produto === item.nome_produto);

    if (existing) {
      updated.push(unwrapCommandResult(await atualizarProdutoOferta(existing.id, serviceItem)));
    } else {
      created.push(unwrapCommandResult(await criarProdutoOferta(serviceItem)));
    }
  }

  return { created, updated, removed };
}

