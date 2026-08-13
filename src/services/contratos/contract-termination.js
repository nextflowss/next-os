const MS_DAY = 86400000;
export const TERMINATION_PENALTY_PERCENT = 30;

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

function utc(value) {
  const [y, m, d] = String(value).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function addDays(value, amount) {
  return new Date(utc(value) + amount * MS_DAY).toISOString().slice(0, 10);
}

function addMonths(value, amount) {
  const [y, m, d] = String(value).split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + amount, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

export function isTerminationPenaltyEligible(product) {
  return ["recorrencia", "assinatura", "projeto"].includes(String(product?.tipo_contrato || ""));
}

export function getContractEndExclusive(contract) {
  if (validDate(contract?.data_fim)) return addDays(contract.data_fim, 1);
  const months = Number(contract?.duracao_minima_meses || 0);
  if (validDate(contract?.data_inicio) && Number.isInteger(months) && months > 0) return addMonths(contract.data_inicio, months);
  return "";
}

export function calculateTerminationPreview({ contract, product, financeItems = [], requestDate }) {
  const start = validDate(contract?.data_inicio) ? contract.data_inicio : "";
  const endExclusive = getContractEndExclusive(contract);
  if (!start || !endExclusive || !validDate(requestDate)) throw new Error("Revise a vigência do contrato e a data da solicitação.");
  const totalDays = Math.max(1, Math.round((utc(endExclusive) - utc(start)) / MS_DAY));
  const remainingDays = Math.max(0, Math.round((utc(endExclusive) - Math.max(utc(requestDate), utc(start))) / MS_DAY));
  const months = Number(contract?.duracao_minima_meses || 0);
  const value = Number(contract?.valor_mensal || 0);
  const contractTotal = contract?.tipo_valor === "mensal" ? value * (months > 0 ? months : totalDays / 30.436875) : value;
  const remainingBase = Math.max(0, contractTotal * remainingDays / totalDays);
  const eligible = isTerminationPenaltyEligible(product);
  const penalty = eligible ? remainingBase * TERMINATION_PENALTY_PERCENT / 100 : 0;
  const futureAccounts = financeItems.filter((item) => item?.natureza === "conta_receber" && !["pago", "cancelado"].includes(item.status_pagamento) && validDate(item.data_vencimento) && item.data_vencimento >= requestDate);
  const overdueAccounts = financeItems.filter((item) => item?.natureza === "conta_receber" && !["pago", "cancelado"].includes(item.status_pagamento) && validDate(item.data_vencimento) && item.data_vencimento < requestDate);
  return { start, endDate: addDays(endExclusive, -1), totalDays, remainingDays, contractTotal, remainingBase, eligible, penaltyPercent: eligible ? TERMINATION_PENALTY_PERCENT : 0, penalty, futureAccounts, overdueAccounts };
}
