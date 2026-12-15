// All allocations use integer cents. The immutable command plan can be replayed.
export const BATCH_METHODS = [
  { value: "pix", label: "PIX" }, { value: "dinheiro", label: "Dinheiro" },
  { value: "cartao", label: "Cartão" }, { value: "boleto", label: "Boleto" },
  { value: "transferencia", label: "Transferência" }, { value: "outro", label: "Outro" },
];

export function moneyCents(value) {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error("Informe valores com até duas casas decimais.");
  const cents = Math.round(Number(text) * 100);
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("Valor inválido.");
  return cents;
}

export function makeBatchPlan(accounts, methods, date, batchId) {
  if (!accounts.length || accounts.length > 50) throw new Error("Selecione de 1 a 50 contas em aberto.");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(batchId)) throw new Error("Identificador de lote inválido.");
  const d = new Date(date + "T12:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== date) throw new Error("Informe uma data válida.");
  if (!methods.length || methods.length > BATCH_METHODS.length || new Set(methods.map(m => m.method)).size !== methods.length) throw new Error("Escolha formas de pagamento diferentes.");
  const nature = accounts[0].natureza;
  if (!["conta_receber", "conta_pagar"].includes(nature) || accounts.some(a => !a.id || a.natureza !== nature || a.arquivado === true || ["pago", "cancelado"].includes(a.status_pagamento)) || new Set(accounts.map(a => a.id)).size !== accounts.length) throw new Error("Selecione apenas contas abertas do mesmo tipo.");
  const ordered = [...accounts].sort((a,b) => String(a.data_vencimento || "9999").localeCompare(String(b.data_vencimento || "9999")) || String(a.id).localeCompare(String(b.id)));
  const balances = ordered.map(a => moneyCents(a.saldo_aberto));
  if (balances.some(n => n <= 0)) throw new Error("Há conta sem saldo disponível.");
  const total = balances.reduce((a,b) => a+b,0);
  const amounts = methods.map(m => {
    if (!BATCH_METHODS.some(x => x.value === m.method)) throw new Error("Selecione cada forma de pagamento.");
    const cents = moneyCents(m.amount);
    if (cents <= 0) throw new Error("Cada forma deve ter valor maior que zero.");
    return cents;
  });
  const received = amounts.reduce((a,b) => a+b,0);
  if (!Number.isSafeInteger(total) || received > total) throw new Error("O total informado ultrapassa o saldo selecionado.");
  const lines = [];
  for (let m = 0; m < methods.length; m++) {
    let remaining = amounts[m];
    for (let a = 0; a < ordered.length && remaining; a++) {
      const cents = Math.min(remaining, balances[a]);
      if (!cents) continue;
      balances[a] -= cents;
      remaining -= cents;
      lines.push({ account: ordered[a], cents, method: methods[m].method, date, commandId: `lot:${batchId}:m${m}:a${a}` });
    }
    if (remaining) throw new Error("Não foi possível distribuir o total.");
  }
  return { batchId, lines, total, received, remaining: total - received, date, nature };
}

// Stop on the first uncertain write. A retry uses the identical command IDs,
// and already confirmed lines are not submitted again.
export async function runBatchPlan(plan, confirmed, settle, isCurrent = () => true) {
  const done = [...confirmed];
  const completed = new Set(done.map(x => x.line.commandId));
  for (const line of plan.lines) {
    if (completed.has(line.commandId)) continue;
    if (!isCurrent()) return { done, error: "Empresa ou sessão alterada. Lote interrompido." };
    try {
      const result = await settle(line);
      const entry = result?.settlement;
      if (!entry?.id || entry.baixa_id !== line.commandId || entry.financeiro_origem_id !== line.account.id || entry.metodo_pagamento !== line.method || entry.data_pagamento !== line.date || moneyCents(entry.total_previsto) !== line.cents || !["parcial","total"].includes(entry.baixa_tipo) || String(result?.record?.id || "") !== String(line.account.id)) throw new Error("Movimento não confirmado.");
      if (!isCurrent()) return { done, error: "Sessão alterada após uma solicitação. Confira a conta antes de continuar." };
      done.push({ line, entry });
    } catch {
      return { done, error: "Uma baixa não foi confirmada. Confira o histórico e retome com a mesma referência; nenhuma baixa posterior foi solicitada." };
    }
  }
  return { done, error: "" };
}

export function receiptGroups(plan, done) {
  if (plan.nature !== "conta_receber" || done.length !== plan.lines.length) return [];
  const groups = new Map();
  for (const item of done) {
    const { line } = item;
    const key = JSON.stringify([line.account.cliente_id ? "client:" + line.account.cliente_id : "account:" + line.account.id, line.method]);
    if (!groups.has(key)) groups.set(key, { id: plan.batchId + "-" + (groups.size + 1), method: line.method, date: line.date, clientId: line.account.cliente_id || "", payer: line.account.favorecido || "", items: [], cents: 0 });
    const group = groups.get(key);
    group.items.push(item); group.cents += line.cents;
  }
  return [...groups.values()];
}

// Native backend returns one committed receipt for the entire frozen plan.
// Never expose a subset of receipts when the response is incomplete.
export function confirmAtomicBatch(plan, response) {
  const summary = response?.summary;
  if (response?.batchId !== plan.batchId || response?.auditRecorded !== true ||
      typeof response.idempotentReplay !== "boolean" || !Array.isArray(response.results) ||
      response.results.length !== plan.lines.length || summary?.lines !== plan.lines.length ||
      summary.totalCents !== plan.total || summary.receivedCents !== plan.received || summary.remainingCents !== plan.remaining) {
    throw new Error("Lote não confirmado. Retome somente a mesma referência.");
  }
  const entries = new Set();
  return plan.lines.map((line, index) => {
    const result = response.results[index], entry = result?.settlement;
    if (result?.record?.id !== line.account.id || result.auditRecorded !== true ||
        result.idempotentReplay !== response.idempotentReplay ||
        !entry?.id || entries.has(entry.id) || entry.baixa_id !== line.commandId ||
        entry.financeiro_origem_id !== line.account.id || entry.metodo_pagamento !== line.method ||
        entry.data_pagamento !== line.date || moneyCents(entry.total_previsto) !== line.cents ||
        !["parcial", "total"].includes(entry.baixa_tipo)) throw new Error("Movimento do lote não confirmado.");
    entries.add(entry.id);
    return { line, entry };
  });
}
export function atomicBatchInput({ accounts, methods, date, batchId, empresaId }) {
  return {
    empresaId, batchId, date,
    accounts: accounts.map(a => ({ id: a.id, natureza: a.natureza, saldo_aberto: moneyCents(a.saldo_aberto) / 100, data_vencimento: a.data_vencimento || "" })),
    methods: methods.map(m => ({ method: m.method, amount: moneyCents(m.amount) / 100 })),
  };
}
