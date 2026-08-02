export const MONTHLY_PAYMENT_CONDITION = "Pagamento mensal conforme o vencimento cadastrado.";
export const UPFRONT_PAYMENT_CONDITION = "Pagamento integral no início.";

export function equalInstallmentsCondition(count) {
  return `${count} parcelas mensais iguais conforme o vencimento cadastrado.`;
}

function normalized(value) {
  return String(value || "").trim();
}

function validIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized(value));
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

function splitCurrency(total, count) {
  const cents = Math.round(Number(total) * 100);
  const base = Math.floor(cents / count);
  const remainder = cents - base * count;
  return Array.from({ length: count }, (_, index) => (base + (index < remainder ? 1 : 0)) / 100);
}

function manual(reason) {
  return { automatic: false, reason, installments: [] };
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
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
    return manual("Informe no contrato um dia de vencimento entre 1 e 31.");
  }

  let installmentCount;
  let values;
  let kind;
  if (contract.tipo_valor === "mensal" && condition === MONTHLY_PAYMENT_CONDITION) {
    if (!Number.isInteger(duration) || duration < 1) {
      return manual("Informe a duração mínima em meses para o cronograma mensal.");
    }
    installmentCount = duration;
    values = Array.from({ length: installmentCount }, () => value);
    kind = "mensalidade";
  } else if (contract.tipo_valor === "total" && count === 1 && condition === UPFRONT_PAYMENT_CONDITION) {
    installmentCount = 1;
    values = [value];
    kind = "pagamento";
  } else if (
    contract.tipo_valor === "total"
    && Number.isInteger(count)
    && count > 1
    && condition === equalInstallmentsCondition(count)
  ) {
    installmentCount = count;
    values = splitCurrency(value, count);
    kind = "parcela";
  } else {
    return manual("A condição financeira registrada é personalizada e exige revisão manual antes de criar cobranças.");
  }

  const firstDue = firstDueDate(contract.data_inicio, dueDay);
  const code = normalized(contract.codigo_contrato) || normalized(contract.id);
  const label = installmentCount === 1 ? "01/01" : null;
  const advertising = Number(contract.verba_anuncio || 0);
  const base = {
    contrato_id: contract.id,
    cliente_id: contract.cliente_id || client?.id || "",
    ciclo_mensal_id: "",
    plano: normalized(contract.nome_contrato),
    renovacao: Boolean(contract.renovacao),
    status_pagamento: "pendente",
    saude_financeira: "em_dia",
  };
  const installments = values.map((installmentValue, index) => {
    const position = `${String(index + 1).padStart(2, "0")}/${String(installmentCount).padStart(2, "0")}`;
    const adValue = index === 0 && advertising > 0 ? advertising : 0;
    return {
      ...base,
      registro_financeiro: `${code} | ${kind} ${label || position}`,
      valor_mensal: installmentValue,
      verba_anuncio: adValue,
      total_previsto: installmentValue + adValue,
      data_vencimento: addMonths(firstDue, index, dueDay),
      observacoes: `Cronograma derivado do contrato: ${position}.`,
    };
  });
  return { automatic: true, reason: "Cronograma derivado exclusivamente dos campos registrados no contrato.", installments };
}
