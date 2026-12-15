// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { appParams } from "@/lib/app-params";
import { X } from "lucide-react";
import { jsPDF } from "jspdf";
import { toast } from "sonner";
import { businessDateKey } from "@/features/os/shared/operational-date-range";
import { authorizedDataService } from "@/services/access/access.service";
import { getOperationalAccessScope } from "@/services/access/operational-cache";
import { previewPdfHtml } from "@/services/pdf/pdfDownload";
import { BATCH_METHODS, makeBatchPlan, moneyCents, runBatchPlan, receiptGroups, confirmAtomicBatch, atomicBatchInput } from "./batchSettlement";

const brl = cents => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const label = method => BATCH_METHODS.find(x => x.value === method)?.label || method;
const title = account => account.registro_financeiro || account.descricao || account.id;
const input = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";
const action = "rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:opacity-40";

async function verifyReceipt(group) {
  for (const { line, entry } of group.items) {
    const rows = await authorizedDataService.listFinancialSettlements(line.account.id);
    const persisted = rows.filter(r => r.id === entry.id && r.baixa_id === line.commandId && r.arquivado !== true);
    if (rows.length >= 500 || persisted.length !== 1 || rows.some(r => r.baixa_tipo === "estorno" && r.baixa_estorno_de_id === entry.id && r.arquivado !== true)
      || persisted[0].metodo_pagamento !== line.method || persisted[0].data_pagamento !== line.date || moneyCents(persisted[0].total_previsto) !== line.cents) throw new Error("Recibo indisponível: movimento alterado, estornado ou histórico incompleto.");
  }
}

function receiptBlob(group, client, company) {
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const left = 44, right = 551;
  let y = 50;
  const line = (text, size = 11, bold = false) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal"); pdf.setFontSize(size);
    const parts = pdf.splitTextToSize(String(text), right - left);
    for (const part of parts) {
      if (y > 780) { pdf.addPage(); y = 50; }
      pdf.text(part, left, y); y += size + 7;
    }
  };
  line(company.nome_fantasia || company.razao_social || company.nome || "Empresa", 16, true);
  if (company.cpf_cnpj) line("CPF/CNPJ: " + company.cpf_cnpj);
  y += 12; line("RECIBO DE RECEBIMENTO", 20, true);
  line("Referência: " + group.id);
  line("Recebemos de: " + (client?.nome_fantasia || client?.nome || group.payer || "Pagador não identificado"));
  if (client?.cnpj || client?.cpf) line("CPF/CNPJ: " + (client.cnpj || client.cpf));
  line("Data: " + group.date.split("-").reverse().join("/"));
  line("Forma: " + label(group.method));
  y += 8; line("Total recebido: " + brl(group.cents), 18, true);
  y += 8; line("Alocação do pagamento", 13, true);
  for (const { line: item, entry } of group.items) {
    line(title(item.account) + " — " + brl(item.cents));
    line("Movimento: " + entry.id, 9);
  }
  y += 12; line("Recibo emitido a partir de movimentos confirmados no Next OS. Não implica quitação de outros saldos.", 9);
  return pdf.output("blob");
}

export function BatchSettlementDialog({ accounts, view, empresaId, clients = [], company = {}, onRefresh, onClose }) {
  const [date, setDate] = useState(businessDateKey);
  const [methods, setMethods] = useState(() => [{ method: "", amount: (accounts.reduce((sum, a) => sum + moneyCents(a.saldo_aberto), 0) / 100).toFixed(2) }]);
  const [batchId] = useState(() => globalThis.crypto.randomUUID());
  const [frozen, setFrozen] = useState(null);
  const [done, setDone] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receiptBusy, setReceiptBusy] = useState("");
  const running = useRef(false);
  const nativeInput = useRef(null);
  const mounted = useRef(true);
  const scope = useRef(getOperationalAccessScope());
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const isCurrent = () => mounted.current && scope.current === getOperationalAccessScope();
  let preview = null, validation = "";
  try { preview = frozen || makeBatchPlan(accounts, methods, date, batchId); }
  catch (e) { validation = e.message; }
  const complete = Boolean(frozen && done.length === frozen.lines.length);
  const groups = complete ? receiptGroups(frozen, done) : [];
  const total = accounts.reduce((sum, a) => sum + moneyCents(a.saldo_aberto), 0);
  const updateMethod = (i, patch) => setMethods(old => old.map((m,j) => j === i ? { ...m, ...patch } : m));
  const submit = async () => {
    if (running.current || !preview || complete || !empresaId || !isCurrent()) return;
    running.current = true; setBusy(true); setError("");
    try {
      if (!frozen) {
        // Validate the selected balances before the first write, in addition to
        // the server's per-account check. Never resnapshot a partially run plan.
        for (const account of accounts) {
          if (!isCurrent()) throw new Error("Sessão alterada.");
          const current = await authorizedDataService.getRecord("Financeiro", account.id);
          if (current.arquivado === true || ["pago","cancelado"].includes(current.status_pagamento) || current.natureza !== account.natureza || moneyCents(current.saldo_aberto ?? (Number(current.total_previsto) - Number(current.total_baixado || 0)).toFixed(2)) !== moneyCents(account.saldo_aberto)) throw new Error("O saldo selecionado mudou. Feche e selecione novamente.");
        }
        if (appParams.nativeSession === true) nativeInput.current = atomicBatchInput({ accounts, methods, date, batchId, empresaId });
        setFrozen(preview);
      }
      if (appParams.nativeSession === true) {
        if (!nativeInput.current || !isCurrent()) throw new Error("Sessão ou referência do lote alterada.");
        const response = await authorizedDataService.settleFinancialBatch(nativeInput.current);
        const confirmed = confirmAtomicBatch(preview, response);
        if (isCurrent()) { setDone(confirmed); setError(""); onRefresh(); }
        return;
      }
      const result = await runBatchPlan(preview, done, line => authorizedDataService.settleFinancial({
        id: line.account.id, empresaId, commandId: line.commandId,
        data: { valor: line.cents / 100, data_pagamento: line.date, metodo_pagamento: line.method, observacao: "Baixa em lote " + batchId },
      }), isCurrent);
      if (isCurrent()) { setDone(result.done); setError(result.error); onRefresh(); }
    } catch (e) {
      if (isCurrent()) setError(e.message || "Não foi possível confirmar os saldos.");
    } finally {
      running.current = false;
      if (isCurrent()) setBusy(false);
    }
  };
  const close = () => {
    if (running.current || receiptBusy) return;
    if (frozen && !complete && !window.confirm("Há baixas possivelmente registradas. Anote a referência e consulte os históricos antes de iniciar outro lote. Fechar?")) return;
    onClose();
  };
  const openReceipt = async group => {
    if (receiptBusy || !isCurrent()) return;
    setReceiptBusy(group.id);
    try {
      const client = clients.find(c => c.id === group.clientId);
      await previewPdfHtml({ title: "Recibo · " + label(group.method), fileName: "Recibo-lote-" + group.id + ".pdf", buildPdfBlob: async () => {
        await verifyReceipt(group);
        if (!isCurrent()) throw new Error("Sessão alterada.");
        return receiptBlob(group, client, company);
      } });
    } catch (e) { toast.error(e.message || "Não foi possível emitir o recibo."); }
    finally { if (isCurrent()) setReceiptBusy(""); }
  };
  return <div className="os-modal-overlay fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-3" >
    <section role="dialog" aria-modal="true" aria-label="Baixa em lote" className="os-modal-panel max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{view === "receber" ? "Receber em lote" : "Pagar em lote"}</h2>
        <button type="button" aria-label="Fechar lote" onClick={close} disabled={busy || Boolean(receiptBusy)}><X className="h-5 w-5"/></button>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{accounts.length} conta(s) · saldo {brl(total)}. Distribuição por vencimento, do mais antigo ao mais recente.</p>
      <fieldset disabled={Boolean(frozen) || busy} className="mt-4 space-y-3">
        <label className="block text-sm">Data da baixa <input type="date" className={input} value={date} onChange={e => setDate(e.target.value)}/></label>
        {methods.map((method, i) => <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <label className="text-xs">Forma {i+1}<select className={input} value={method.method} onChange={e => updateMethod(i,{method:e.target.value})}><option value="">Selecione</option>{BATCH_METHODS.map(m => <option key={m.value} value={m.value} disabled={methods.some((x,j) => j !== i && x.method === m.value)}>{m.label}</option>)}</select></label>
          <label className="text-xs">Valor (R$)<input type="number" min="0.01" step="0.01" className={input} value={method.amount} onChange={e => updateMethod(i,{amount:e.target.value})}/></label>
          <button className={action} type="button" disabled={methods.length === 1} aria-label={"Remover forma " + (i+1)} onClick={() => setMethods(old => old.filter((_,j) => j !== i))}>×</button>
        </div>)}
        <button className={action} type="button" disabled={methods.length >= BATCH_METHODS.length} onClick={() => setMethods(old => [...old,{method:"",amount:""}])}>+ Adicionar forma</button>
      </fieldset>
      {preview ? <div className="mt-4 space-y-2">
        <div className="flex justify-between text-sm"><span>Total desta baixa</span><strong>{brl(preview.received)}</strong></div>
        <div className="flex justify-between text-sm"><span>Saldo restante previsto</span><strong>{brl(preview.remaining)}</strong></div>
        <h3 className="mt-3 text-sm font-semibold">Distribuição por lançamento</h3>
        {preview.lines.map(line => <div key={line.commandId} className="flex justify-between gap-2 border-b border-border py-2 text-xs"><span>{title(line.account)} · {label(line.method)}{done.some(x => x.line.commandId === line.commandId) ? " · Confirmado" : ""}</span><strong className="whitespace-nowrap">{brl(line.cents)}</strong></div>)}
      </div> : <p className="mt-3 text-xs text-muted-foreground">{validation}</p>}
      {frozen ? <p className="mt-3 break-all text-xs text-muted-foreground">Referência: {batchId} · {done.length}/{frozen.lines.length} baixas confirmadas.</p> : null}
      {error ? <p role="alert" className="mt-3 rounded-lg border border-red-500/30 p-3 text-sm text-red-500">{error}</p> : null}
      {complete ? <div className="mt-4 space-y-2">
        <p role="status" className="font-semibold text-green-500">Todas as baixas do lote foram confirmadas.</p>
        {groups.map(group => <button type="button" className={action + " block w-full text-left"} key={group.id} disabled={Boolean(receiptBusy)} onClick={() => void openReceipt(group)}>Recibo {label(group.method)} · {clients.find(c => c.id === group.clientId)?.nome || group.payer || "Conta individual"} · {brl(group.cents)}</button>)}
        <button type="button" className={action} onClick={close} disabled={Boolean(receiptBusy)}>Concluir</button>
      </div> : <button type="button" className="mt-4 w-full rounded-xl bg-next-pink px-4 py-3 text-sm font-bold text-white disabled:opacity-40" disabled={busy || !preview || !empresaId} onClick={() => void submit()}>{busy ? "Confirmando baixas..." : frozen ? "Retomar mesma operação" : "Confirmar baixa em lote"}</button>}
    </section>
  </div>;
}
