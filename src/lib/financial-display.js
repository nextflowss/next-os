import { clientDisplayName } from "@/lib/client-display";

function clean(value) {
  return String(value || "").trim();
}

function fraction(source, label) {
  const match = clean(source).match(new RegExp(`${label}\\s*(\\d{1,3})\\s*\\/\\s*(\\d{1,3})`, "i"));
  if (!match) return "";
  return `${Number(match[1])}/${Number(match[2])}`;
}

function titleCaseFirst(value) {
  const text = clean(value);
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

export function financialInstallmentReference(item) {
  const source = [
    item?.registro_financeiro,
    item?.descricao,
    item?.observacoes,
  ].map(clean).filter(Boolean).join(" · ");

  const monthly = fraction(source, "mensalidade");
  const receipt = fraction(source, "recebimento");
  const installment = fraction(source, "parcela");
  const payment = fraction(source, "pagamento");

  if (monthly && (receipt || installment)) return `Mensalidade ${monthly} · Parcela ${receipt || installment}`;
  if (monthly) return `Mensalidade ${monthly}`;
  if (installment) return `Parcela ${installment}`;
  if (receipt) return `Parcela ${receipt}`;
  if (payment) return `Pagamento ${payment}`;

  if (Number(item?.recorrencia_indice) > 0 && Number(item?.recorrencia_total) > 0) {
    return `Parcela ${Number(item.recorrencia_indice)}/${Number(item.recorrencia_total)}`;
  }
  return "";
}

/** @param {{item?:any, client?:any, contract?:any, product?:any, project?:any}} [options] */
export function financialRecordDisplay({ item, client, contract, product, project } = {}) {
  const raw = clean(item?.registro_financeiro);
  const divider = raw.indexOf(" | ");
  const rawCode = divider >= 0 ? raw.slice(0, divider).trim() : raw;
  const rawDetail = divider >= 0 ? raw.slice(divider + 3).trim() : "";
  const contractDerived = clean(item?.origem_lancamento) === "contrato" || Boolean(item?.contrato_id);

  if (!contractDerived) {
    return {
      title: rawCode || clean(item?.descricao) || "Lançamento",
      detail: rawDetail,
      clientName: clean(item?.favorecido) || clientDisplayName(client, ""),
      planName: clean(product?.nome_produto) || clean(item?.plano) || clean(project?.nome_projeto),
      installmentReference: financialInstallmentReference(item),
      contractCode: clean(contract?.codigo_contrato),
    };
  }

  const clientName = clean(item?.favorecido) || clientDisplayName(client, "Cliente");
  const planName = clean(product?.nome_produto) || clean(item?.plano) || clean(contract?.nome_contrato) || "Serviço contratado";
  const installmentReference = financialInstallmentReference(item);
  const contractCode = clean(contract?.codigo_contrato)
    || (/^CTR[-_A-Z0-9]+$/i.test(rawCode) ? rawCode : "");

  return {
    title: clientName,
    detail: [planName ? `Plano: ${planName}` : "", installmentReference].filter(Boolean).join(" · "),
    clientName,
    planName,
    installmentReference,
    contractCode,
  };
}

export function humanizeFinancialScheduleLabel(label) {
  let value = clean(label)
    .replace(/mensalidade\s*0*(\d+)\s*\/\s*0*(\d+)/i, (_, current, total) => `Mensalidade ${Number(current)}/${Number(total)}`)
    .replace(/recebimento\s*0*(\d+)\s*\/\s*0*(\d+)/i, (_, current, total) => `Parcela ${Number(current)}/${Number(total)}`)
    .replace(/parcela\s*0*(\d+)\s*\/\s*0*(\d+)/i, (_, current, total) => `Parcela ${Number(current)}/${Number(total)}`)
    .replace(/pagamento\s*0*(\d+)\s*\/\s*0*(\d+)/i, (_, current, total) => `Pagamento ${Number(current)}/${Number(total)}`);
  value = value.replace(/\s*•\s*/g, " · ");
  return titleCaseFirst(value);
}
