import { clientDisplayName } from "@/lib/client-display";
import { humanizeFinancialScheduleLabel } from "@/lib/financial-display";
import { contractCyclePeriods, paymentDueDateAfterPeriod } from "@/services/contratos/contract-cycle-period";

export const MONTHLY_PAYMENT_CONDITION = "Pagamento mensal conforme o vencimento cadastrado.";
export const UPFRONT_PAYMENT_CONDITION = "Pagamento integral no início.";
export const POSTPAID_PAYMENT_CONDITION = "Pagamento integral no vencimento ao final do contrato.";
export const FORTNIGHT_PAYMENT_CONDITION = "50% no ato e 50% em 15 dias.";

export function equalInstallmentsCondition(count) {
  return `${count} parcelas mensais iguais conforme o vencimento cadastrado.`;
}

export const CONTRACT_FINANCIAL_SCHEDULE_FIELDS = [
  "cliente_id",
  "codigo_contrato",
  "nome_contrato",
  "data_inicio",
  "data_fim",
  "valor_mensal",
  "tipo_valor",
  "forma_pagamento",
  "condicoes_pagamento",
  "dia_vencimento",
  "numero_parcelas",
  "verba_anuncio",
  "renovacao",
  "duracao_minima_meses",
];

export function contractFinancialSchedulePatch(contract = {}) {
  return Object.fromEntries(
    CONTRACT_FINANCIAL_SCHEDULE_FIELDS
      .filter((field) => contract[field] !== undefined)
      .map((field) => [field, contract[field]]),
  );
}

export function contractFinancialScheduleChanged(before = {}, after = {}) {
  return CONTRACT_FINANCIAL_SCHEDULE_FIELDS.some((field) => (
    JSON.stringify(before?.[field] ?? null) !== JSON.stringify(after?.[field] ?? null)
  ));
}

export function shouldReconcileContractFinancialSchedule(before = {}, after = {}) {
  return ["ativo", "pausado"].includes(String(before?.status_contrato || ""))
    && contractFinancialScheduleChanged(before, after);
}

function normalized(value) {
  return String(value || "").trim();
}

function validIsoDate(value) {
  const day = normalized(value);
  const parsed = new Date(day + "T12:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

function dateParts(value) {
  return normalized(value).split("-").map(Number);
}

function isoDate(year, monthIndex, day) {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthIndex, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

function firstDueDate(startDate, dueDay) {
  const [year, month, startDay] = dateParts(startDate);
  const monthOffset = dueDay < startDay ? 1 : 0;
  return isoDate(year, month - 1 + monthOffset, dueDay);
}

function addMonths(date, count, dueDay) {
  const [year, month] = dateParts(date);
  return isoDate(year, month - 1 + count, dueDay);
}

function addDays(date, count) {
  const [year, month, day] = dateParts(date);
  return new Date(Date.UTC(year, month - 1, day + count)).toISOString().slice(0, 10);
}

function splitCurrency(total, count) {
  const cents = Math.round(Number(total) * 100);
  const base = Math.floor(cents / count);
  const remainder = cents - base * count;
  return Array.from({ length: count }, (_, index) => (base + (index < remainder ? 1 : 0)) / 100);
}

function manual(reason) {
  return { automatic: false, reason, installments: [] };
}

export function isSameContractScheduleInstallment(existing, installment) {
  if (!existing || !installment) return false;
  if (existing.arquivado === true) return false;
  if (existing.natureza && existing.natureza !== "conta_receber") return false;
  if (existing.origem_lancamento && existing.origem_lancamento !== "contrato") return false;
  if (existing.contrato_id && installment.contrato_id && String(existing.contrato_id) !== String(installment.contrato_id)) return false;

  if (installment.chave_idempotencia && existing.chave_idempotencia === installment.chave_idempotencia) return true;
  if (installment.registro_financeiro && existing.registro_financeiro === installment.registro_financeiro) return true;

  // A posição textual da mensalidade pode mudar (ex.: 01/03 -> 01/06)
  // quando a vigência é ajustada. A data de vencimento é a identidade
  // operacional estável do slot financeiro dentro do mesmo contrato.
  return validIsoDate(existing.data_vencimento)
    && validIsoDate(installment.data_vencimento)
    && existing.data_vencimento === installment.data_vencimento;
}

export function buildContractFinancialSchedule({ contract, client }) {
  if (!contract?.id) return manual("O contrato ainda não foi salvo.");
  if (!validIsoDate(contract.data_inicio)) return manual("Revise a data de início antes de gerar cobranças.");

  const value = Number(contract.valor_mensal);
  const dueDay = Number(contract.dia_vencimento);
  const count = Number(contract.numero_parcelas);
  const duration = Number(contract.duracao_minima_meses);
  const condition = normalized(contract.condicoes_pagamento);
  if (!(value > 0)) return manual("Revise o valor registrado no contrato.");

  let schedule;
  if (condition === FORTNIGHT_PAYMENT_CONDITION) {
    const split = splitCurrency(value, 2);
    if (contract.tipo_valor === "mensal") {
      if (!Number.isInteger(duration) || duration < 1) {
        return manual("Informe a duração mínima em meses para o cronograma quinzenal.");
      }
      const startDay = dateParts(contract.data_inicio)[2];
      schedule = Array.from({ length: duration }, (_, monthIndex) => {
        const monthStart = addMonths(contract.data_inicio, monthIndex, startDay);
        const monthPosition = `${String(monthIndex + 1).padStart(2, "0")}/${String(duration).padStart(2, "0")}`;
        return [
          { value: split[0], date: monthStart, label: `mensalidade ${monthPosition} • recebimento 01/02` },
          { value: split[1], date: addDays(monthStart, 15), label: `mensalidade ${monthPosition} • recebimento 02/02` },
        ];
      }).flat();
    } else if (contract.tipo_valor === "total") {
      schedule = [
        { value: split[0], date: contract.data_inicio, label: "recebimento 01/02" },
        { value: split[1], date: addDays(contract.data_inicio, 15), label: "recebimento 02/02" },
      ];
    }
  } else if (contract.tipo_valor === "mensal" && condition === MONTHLY_PAYMENT_CONDITION) {
    if (!Number.isInteger(duration) || duration < 1) {
      return manual("Informe a duração mínima em meses para o cronograma mensal.");
    }
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
      return manual("Informe no contrato um dia de vencimento entre 1 e 31.");
    }
    const periods = contractCyclePeriods(contract, duration);
    if (periods.length < duration) {
      return manual("Revise a vigência do contrato antes de gerar o cronograma mensal.");
    }
    schedule = periods.slice(0, duration).map((period, index) => ({
      value,
      date: paymentDueDateAfterPeriod(period.endDate, dueDay),
      label: `mensalidade ${String(index + 1).padStart(2, "0")}/${String(duration).padStart(2, "0")}`,
      competency: period.monthRef,
    }));
  } else if (condition === POSTPAID_PAYMENT_CONDITION) {
    if (contract.tipo_valor !== "total" || count !== 1 || !validIsoDate(contract.data_fim) || contract.data_fim < contract.data_inicio) return manual("Informe a data final válida e pagamento único do contrato avulso pós-pago.");
    schedule = [{ value, date: contract.data_fim, label: "pagamento 01/01" }];
  } else if (contract.tipo_valor === "total" && count === 1 && condition === UPFRONT_PAYMENT_CONDITION) {
    schedule = [{ value, date: contract.data_inicio, label: "pagamento 01/01" }];
  } else if (
    contract.tipo_valor === "total"
    && Number.isInteger(count)
    && count > 1
    && condition === equalInstallmentsCondition(count)
  ) {
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
      return manual("Informe no contrato um dia de vencimento entre 1 e 31.");
    }
    const firstDue = firstDueDate(contract.data_inicio, dueDay);
    schedule = splitCurrency(value, count).map((installmentValue, index) => ({
      value: installmentValue,
      date: addMonths(firstDue, index, dueDay),
      label: `parcela ${String(index + 1).padStart(2, "0")}/${String(count).padStart(2, "0")}`,
    }));
  }
  if (!schedule) {
    return manual("A condição financeira registrada é personalizada e exige revisão manual antes de criar cobranças.");
  }

  const code = normalized(contract.codigo_contrato) || normalized(contract.id);
  const advertising = Number(contract.verba_anuncio || 0);
  const clientName = clientDisplayName(client, "Cliente");
  const planName = normalized(contract.nome_contrato) || "Serviço contratado";
  const base = {
    tipo_movimento: "entrada",
    natureza: "conta_receber",
    origem_lancamento: "contrato",
    contrato_id: contract.id,
    cliente_id: contract.cliente_id || client?.id || "",
    projeto_id: "",
    ciclo_mensal_id: "",
    plano: planName,
    favorecido: clientName,
    categoria: contract.tipo_valor === "mensal" ? "Mensalidade" : "Parcela contratual",
    renovacao: Boolean(contract.renovacao),
    tipo_agendamento: contract.tipo_valor === "mensal" ? "recorrente" : schedule.length > 1 ? "parcelada" : "unica",
    recorrencia_grupo_id: contract.id,
    recorrencia_total: schedule.length,
    recorrencia_periodicidade: "mensal",
    status_pagamento: "pendente",
    saude_financeira: "em_dia",
  };
  const installments = schedule.map((entry, index) => {
    const adValue = index === 0 && advertising > 0 ? advertising : 0;
    return {
      ...base,
      registro_financeiro: `${clientName} | ${planName} • ${humanizeFinancialScheduleLabel(entry.label)}`,
      descricao: `${humanizeFinancialScheduleLabel(entry.label)} do plano ${planName}. Contrato ${code}.`,
      chave_idempotencia: `contrato:${contract.id}:${entry.label}`,
      recorrencia_indice: index + 1,
      valor_mensal: entry.value,
      verba_anuncio: adValue,
      total_previsto: entry.value + adValue,
      data_vencimento: entry.date,
      observacoes: `Cronograma derivado do contrato ${code}: ${entry.label}.`,
    };
  });
  return { automatic: true, reason: "Cronograma derivado exclusivamente dos campos registrados no contrato.", installments };
}
