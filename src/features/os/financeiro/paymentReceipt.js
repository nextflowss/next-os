import { jsPDF } from "jspdf";
import { toast } from "sonner";
import { previewPdfHtml } from "@/services/pdf/pdfDownload";
import { financialRecordDisplay } from "@/lib/financial-display";

function money(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value || 0));
}

function dateBR(value) {
  if (!value) return "—";
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleDateString("pt-BR");
}

function methodLabel(value) {
  return ({
    pix: "PIX",
    boleto: "Boleto",
    cartao: "Cartão",
    dinheiro: "Dinheiro",
    transferencia: "Transferência",
    outro: "Outro",
  })[String(value || "").toLowerCase()] || String(value || "Não informado").replaceAll("_", " ");
}

function clean(value) {
  return String(value || "").trim();
}

function shortReceiptId(entry) {
  const raw = clean(entry?.baixa_id || entry?.id || "recibo");
  return raw.replace(/[^a-zA-Z0-9]/g, "").slice(-10).toUpperCase() || "RECIBO";
}

function receiptFileName(entry) {
  const date = clean(entry?.data_pagamento || "").replaceAll("-", "") || new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `Recibo-${date}-${shortReceiptId(entry)}.pdf`;
}

function clientDocument(client) {
  if (!client) return "";
  const value = clean(client.cnpj || client.cpf);
  if (!value) return "";
  return `${client.cnpj ? "CNPJ" : "CPF"}: ${value}`;
}

function wrap(pdf, text, width) {
  return pdf.splitTextToSize(clean(text), width);
}

async function companyLogoPngDataUrl(url) {
  const source = clean(url);
  if (!source || typeof fetch !== "function" || typeof document === "undefined" || typeof Image === "undefined") return "";
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timeout = window.setTimeout(() => controller?.abort(), 1500);
  let objectUrl = "";
  try {
    const response = await fetch(source, controller ? { signal: controller.signal } : undefined);
    if (!response.ok) return "";
    const blob = await response.blob();
    objectUrl = URL.createObjectURL(blob);
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("logo_load_failed"));
      element.src = objectUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, image.naturalWidth || image.width || 1);
    canvas.height = Math.max(1, image.naturalHeight || image.height || 1);
    const context = canvas.getContext("2d");
    if (!context) return "";
    context.drawImage(image, 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    return "";
  } finally {
    window.clearTimeout(timeout);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/** @param {{account?: any, entry?: any, client?: any, contract?: any, product?: any, company?: {nome_fantasia?:string, razao_social?:string, cpf_cnpj?:string, logo_url?:string, endereco?:string, numero?:string, bairro?:string, cidade?:string, uf?:string}, companyName?:string}} context */
export function paymentReceiptData({ account, entry, client, contract, product, company = {}, companyName = "Empresa" }) {
  const display = financialRecordDisplay({ item: account, client, contract, product });
  const reference = [display.planName, display.installmentReference].filter(Boolean).join(" · ") || clean(account?.descricao || account?.registro_financeiro || entry?.descricao || "serviço contratado");
  const payer = display.clientName || clean(account?.favorecido) || "Cliente";
  const amount = Number(entry?.total_previsto || 0);
  const receiptId = shortReceiptId(entry);
  const issuerName = clean(company?.nome_fantasia || company?.razao_social || companyName) || "Empresa";
  const issuerDocument = clean(company?.cpf_cnpj);
  const issuerAddress = [company?.endereco, company?.numero, company?.bairro, company?.cidade, company?.uf].map(clean).filter(Boolean).join(" · ");
  return {
    companyName: issuerName,
    companyLogoUrl: clean(company?.logo_url),
    companyDocument: issuerDocument ? `CPF/CNPJ: ${issuerDocument}` : "",
    companyAddress: issuerAddress,
    payer,
    payerDocument: clientDocument(client),
    amount,
    date: dateBR(entry?.data_pagamento),
    dueDate: dateBR(account?.data_vencimento),
    method: methodLabel(entry?.metodo_pagamento),
    reference,
    planName: display.planName,
    installmentReference: display.installmentReference,
    contractCode: display.contractCode,
    note: clean(entry?.observacoes),
    receiptId,
    fileName: receiptFileName(entry),
  };
}

export async function buildPaymentReceiptPdfBlob(context) {
  const data = paymentReceiptData(context);
  const logoDataUrl = await companyLogoPngDataUrl(data.companyLogoUrl);
  const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const margin = 48;
  const contentWidth = pageWidth - margin * 2;

  pdf.setDrawColor(32, 32, 38);
  pdf.setLineWidth(1.2);
  pdf.roundedRect(margin, 44, contentWidth, 540, 14, 14, "S");

  let issuerX = margin + 24;
  let issuerTextWidth = 250;
  if (logoDataUrl) {
    try {
      const properties = pdf.getImageProperties(logoDataUrl);
      const maxWidth = 105;
      const maxHeight = 32;
      const ratio = Math.max(0.1, Number(properties?.width || 1) / Math.max(1, Number(properties?.height || 1)));
      const logoWidth = Math.min(maxWidth, maxHeight * ratio);
      const logoHeight = logoWidth / ratio;
      pdf.addImage(logoDataUrl, "PNG", margin + 24, 59, logoWidth, logoHeight, undefined, "FAST");
      issuerX = margin + 24 + maxWidth + 14;
      issuerTextWidth = 155;
    } catch {
      issuerX = margin + 24;
      issuerTextWidth = 250;
    }
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.setTextColor(120, 120, 130);
  pdf.text(pdf.splitTextToSize(data.companyName.toUpperCase(), issuerTextWidth).slice(0, 1), issuerX, 78);
  if (data.companyDocument) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(135, 135, 145);
    pdf.text(data.companyDocument, issuerX, 91);
  }
  if (data.companyAddress) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(135, 135, 145);
    pdf.text(pdf.splitTextToSize(data.companyAddress, issuerTextWidth).slice(0, 1), issuerX, 102);
  }

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(24);
  pdf.setTextColor(18, 18, 22);
  // Cabecalho em duas faixas: nunca sobrepor endereco do emitente e titulo.
  pdf.text("RECIBO", margin + 24, 146);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(120, 120, 130);
  pdf.text(`Nº ${data.receiptId}`, pageWidth - margin - 24, 78, { align: "right" });
  pdf.text(`Emitido em ${new Date().toLocaleDateString("pt-BR")}`, pageWidth - margin - 24, 94, { align: "right" });

  pdf.setDrawColor(225, 225, 232);
  pdf.line(margin + 24, 165, pageWidth - margin - 24, 165);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(11);
  pdf.setTextColor(70, 70, 78);
  pdf.text("Recebemos de", margin + 24, 193);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.setTextColor(20, 20, 24);
  const payerLines = wrap(pdf, data.payer, contentWidth - 48);
  pdf.text(payerLines, margin + 24, 216);

  let y = 216 + payerLines.length * 17;
  if (data.payerDocument) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.setTextColor(105, 105, 115);
    pdf.text(data.payerDocument, margin + 24, y + 4);
    y += 24;
  }

  y += 14;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(105, 105, 115);
  pdf.text("Valor recebido", margin + 24, y);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(26);
  pdf.setTextColor(18, 18, 22);
  pdf.text(money(data.amount), margin + 24, y + 30);

  y += 66;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(105, 105, 115);
  pdf.text("Referente a", margin + 24, y);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.setTextColor(35, 35, 42);
  const referenceLines = wrap(pdf, data.reference, contentWidth - 48);
  pdf.text(referenceLines, margin + 24, y + 18);
  y += 18 + referenceLines.length * 14;
  if (data.contractCode) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(105, 105, 115);
    pdf.text(`Contrato vinculado: ${data.contractCode}`, margin + 24, y + 10);
    y += 18;
  }
  y += 12;

  const gap = 8;
  const boxWidth = (contentWidth - 48 - gap * 2) / 3;
  pdf.setDrawColor(232, 232, 238);
  pdf.setFillColor(248, 248, 250);
  pdf.roundedRect(margin + 24, y, boxWidth, 58, 8, 8, "FD");
  pdf.roundedRect(margin + 24 + boxWidth + gap, y, boxWidth, 58, 8, 8, "FD");
  pdf.roundedRect(margin + 24 + (boxWidth + gap) * 2, y, boxWidth, 58, 8, 8, "FD");

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(7.5);
  pdf.setTextColor(120, 120, 130);
  pdf.text("VENCIMENTO", margin + 34, y + 17);
  pdf.text("RECEBIMENTO", margin + 34 + boxWidth + gap, y + 17);
  pdf.text("FORMA DE PAGAMENTO", margin + 34 + (boxWidth + gap) * 2, y + 17);

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10.5);
  pdf.setTextColor(30, 30, 35);
  pdf.text(data.dueDate, margin + 34, y + 39);
  pdf.text(data.date, margin + 34 + boxWidth + gap, y + 39);
  pdf.text(data.method, margin + 34 + (boxWidth + gap) * 2, y + 39);

  if (data.note) {
    y += 78;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(120, 120, 130);
    pdf.text("OBSERVAÇÃO", margin + 24, y);
    pdf.setFontSize(9);
    pdf.setTextColor(75, 75, 82);
    const noteLines = wrap(pdf, data.note, contentWidth - 48).slice(0, 3);
    pdf.text(noteLines, margin + 24, y + 15);
    y += 15 + noteLines.length * 12;
  }

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(145, 145, 155);
  const footerY = Math.max(605, y + 18);
  pdf.text("Recibo emitido a partir do recebimento registrado no Next OS.", margin, footerY);
  pdf.text("Documento referente exclusivamente ao pagamento identificado acima.", margin, footerY + 14);

  return pdf.output("blob");
}

/** @param {Parameters<typeof paymentReceiptData>[0]} context
 * @param {{onClose?: () => void}} [options] */
export async function previewPaymentReceipt(context, { onClose } = {}) {
  const data = paymentReceiptData(context);
  return previewPdfHtml({
    onClose,
    title: `Recibo · ${data.payer}`,
    fileName: data.fileName,
    buildPdfBlob: () => buildPaymentReceiptPdfBlob(context),
  });
}

function whatsappMessage(data) {
  return [
    `Olá! Segue o recibo do pagamento de ${money(data.amount)}.`,
    `Referência: ${data.reference}`,
    data.contractCode ? `Contrato: ${data.contractCode}` : "",
    `Vencimento: ${data.dueDate}`,
    `Recebido em: ${data.date}`,
    `Recibo: ${data.receiptId}`,
  ].filter(Boolean).join("\n");
}

function normalizeWhatsappPhone(value) {
  const digits = clean(value).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55")) return digits;
  return digits.length >= 10 ? `55${digits}` : digits;
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function sharePaymentReceipt(context, { directToClient = false } = {}) {
  const data = paymentReceiptData(context);
  const hasNativeShare = !directToClient && typeof navigator !== "undefined" && typeof navigator.share === "function";
  const fallbackWindow = !hasNativeShare && typeof window !== "undefined" ? window.open("about:blank", "_blank") : null;
  const blob = await buildPaymentReceiptPdfBlob(context);
  const file = typeof File === "function" ? new File([blob], data.fileName, { type: "application/pdf" }) : null;
  const sharePayload = file ? { files: [file], title: "Recibo de pagamento", text: whatsappMessage(data) } : null;

  if (hasNativeShare && sharePayload) {
    let canShare = true;
    if (typeof navigator.canShare === "function") {
      try { canShare = navigator.canShare({ files: [file] }); } catch { canShare = false; }
    }
    if (canShare) {
      try {
        await navigator.share(sharePayload);
        return true;
      } catch (error) {
        if (error?.name === "AbortError") return false;
      }
    }
  }

  downloadBlob(blob, data.fileName);
  const phone = directToClient ? normalizeWhatsappPhone(context?.client?.telefone_whatsapp) : "";
  const target = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(whatsappMessage(data))}`
    : `https://wa.me/?text=${encodeURIComponent(whatsappMessage(data))}`;
  if (fallbackWindow && !fallbackWindow.closed) fallbackWindow.location.href = target;
  else window.open(target, "_blank", "noopener,noreferrer");
  toast.info(phone
    ? "O recibo foi baixado e o WhatsApp do cliente foi aberto. Anexe o PDF baixado à conversa."
    : "O recibo foi baixado e o WhatsApp foi aberto. Escolha a conversa e anexe o PDF.");
  return true;
}
