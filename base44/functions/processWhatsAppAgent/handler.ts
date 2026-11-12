import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { planHasCapability } from "../../shared/nextos-access.ts";
import { handleRequest as handleNextosAI } from "../../shared/function-handlers/nextosAI.ts";
import { handleRequest as handleMCP } from "../../shared/function-handlers/nextosMCPRead.ts";
import { handleRequest as handleAuthorizedData } from "../../shared/function-handlers/nextosAuthorizedData.ts";
import {
  activeWhatsAppConnection,
  decryptConnectionToken,
  legacyUazapiInstanceToken,
  normalizeWhatsAppPhone,
  whatsappPhonesEquivalent,
  uazapiBaseUrl,
  uazapiJson,
  waText,
} from "../../shared/whatsapp-uazapi.ts";

type AgentDependencies = {
  createClient?: typeof createClientFromRequest;
  fetchImpl?: typeof fetch;
  envGet?: (name: string) => string | undefined;
  now?: () => Date;
  runAI?: typeof handleNextosAI;
  runMCP?: typeof handleMCP;
  runAuthorized?: typeof handleAuthorizedData;
  decryptToken?: typeof decryptConnectionToken;
  uploadPrivateFile?: (file: File) => Promise<{ file_uri?: string }>;
  createSignedFileUrl?: (fileUri: string, expiresIn: number) => Promise<{ signed_url?: string }>;
  extractUploadedFile?: (fileUrl: string, schema: Record<string, unknown>) => Promise<Record<string, any>>;
  transcribeAudio?: (file: File, profile?: any) => Promise<string>;
};

class WhatsAppAgentError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function parseJson(value: unknown) {
  if (!value || typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function fakeUser(profile: any) {
  return {
    id: waText(profile?.user_id || profile?.id, 180),
    email: waText(profile?.email_normalizado, 320),
    role: String(profile?.papel || "") === "admin" ? "admin" : "user",
    full_name: waText(profile?.nome, 180),
  };
}

function delegatedClient(profile: any, entities: any) {
  const user = fakeUser(profile);
  return {
    auth: { me: async () => user },
    asServiceRole: { entities },
    cleanup: () => undefined,
  };
}

function internalRequest(payload: Record<string, unknown>) {
  return new Request("https://nextos.internal/whatsapp-agent", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function responseData(response: Response) {
  const data = await response.json().catch(() => ({})) as Record<string, any>;
  return { ok: response.ok, status: response.status, data };
}

const FINANCIAL_DOCUMENT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    document_type: { type: "string", enum: ["invoice", "bill", "receipt", "payment_proof", "other"] },
    vendor_name: { type: "string" },
    counterparty_name: { type: "string", description: "Nome da outra parte da transação: pagador em recebimentos ou favorecido em pagamentos." },
    transaction_direction: { type: "string", enum: ["received", "paid", "unknown"], description: "received quando o comprovante indica dinheiro recebido; paid quando indica dinheiro enviado/pago; unknown quando não for possível concluir." },
    amount: { type: "number" },
    document_date: { type: "string", description: "Data do documento em AAAA-MM-DD, ou vazio." },
    due_date: { type: "string", description: "Vencimento em AAAA-MM-DD, ou vazio." },
    payment_date: { type: "string", description: "Data de pagamento em AAAA-MM-DD, ou vazio." },
    payment_method: { type: "string" },
    is_paid: { type: "boolean" },
    description: { type: "string" },
    category: { type: "string" },
    reference_number: { type: "string" },
    confidence: { type: "number" },
  },
  required: [
    "document_type", "vendor_name", "counterparty_name", "transaction_direction", "amount", "document_date", "due_date", "payment_date",
    "payment_method", "is_paid", "description", "category", "reference_number", "confidence",
  ],
};

function mediaKind(snapshot: any) {
  const type = normalizeIntent(snapshot?.message_type);
  const media = normalizeIntent(snapshot?.media_type);
  const mime = normalizeIntent(snapshot?.media_mimetype);
  if (/audio|ptt|voice/.test(type) || /audio|ptt|voice/.test(media) || mime.startsWith("audio/")) return "audio";
  if (/image/.test(type) || /image/.test(media) || mime.startsWith("image/")) return "image";
  if (/document|pdf/.test(type) || /document/.test(media) || mime === "application/pdf") return "document";
  return "";
}

function normalizePaymentMethod(value: unknown) {
  const text = normalizeIntent(value);
  if (text.includes("pix")) return "pix";
  if (text.includes("boleto")) return "boleto";
  if (text.includes("cart")) return "cartao";
  if (text.includes("dinheiro") || text.includes("cash")) return "dinheiro";
  if (text.includes("transfer")) return "transferencia";
  return text ? "outro" : "";
}

function validIsoDate(value: unknown) {
  const text = waText(value, 20);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function normalizedMediaMime(value: unknown) {
  return waText(value, 160).split(";")[0].trim().toLowerCase();
}

function safeMediaFilename(snapshot: any, mimetype: string) {
  const supplied = waText(snapshot?.media_filename, 200).replace(/[^a-zA-Z0-9._ -]/g, "_");
  if (supplied) return supplied;
  const extension = mimetype === "application/pdf" ? ".pdf"
    : mimetype.includes("png") ? ".png"
      : mimetype.includes("webp") ? ".webp"
        : mimetype.startsWith("image/") ? ".jpg"
          : mimetype.includes("mpeg") ? ".mp3"
            : mimetype.includes("mp4") ? ".mp4"
              : mimetype.includes("wav") ? ".wav"
                : mimetype.includes("webm") ? ".webm"
                  : ".bin";
  return `whatsapp-${waText(snapshot?.message_id, 80) || crypto.randomUUID()}${extension}`;
}

async function connectionCredentials(
  entities: any,
  empresaId: string,
  connectionId: string,
  deps: AgentDependencies,
) {
  const envGet = deps.envGet || Deno.env.get;
  let connection = connectionId ? await entities.WhatsAppConnection.get(connectionId).catch(() => null) : null;
  if (!connection) connection = await activeWhatsAppConnection(entities, empresaId);
  if (connection?.id) {
    return {
      connection,
      baseUrl: waText(connection.server_url, 1000).replace(/\/+$/, ""),
      token: await (deps.decryptToken || decryptConnectionToken)(connection, envGet),
    };
  }
  return {
    connection: null,
    baseUrl: uazapiBaseUrl(envGet),
    token: legacyUazapiInstanceToken(envGet),
  };
}

async function downloadWhatsAppMedia(
  entities: any,
  empresaId: string,
  connectionId: string,
  snapshot: any,
  deps: AgentDependencies,
) {
  const messageId = waText(snapshot?.message_id, 240);
  if (!messageId) throw new WhatsAppAgentError(400, "A mídia recebida não possui identificador.", "WHATSAPP_MEDIA_ID_REQUIRED");
  const fetchImpl = deps.fetchImpl || fetch;
  const credentials = await connectionCredentials(entities, empresaId, connectionId, deps);
  if (!credentials.baseUrl || !credentials.token) {
    throw new WhatsAppAgentError(503, "A conexão do WhatsApp não está disponível para baixar a mídia.", "WHATSAPP_MEDIA_CONNECTION_UNAVAILABLE");
  }
  const metadata = await uazapiJson(fetchImpl, `${credentials.baseUrl}/message/download`, {
    method: "POST",
    token: credentials.token,
    body: JSON.stringify({
      id: messageId,
      return_base64: false,
      return_link: true,
      generate_mp3: true,
      transcribe: false,
    }),
  });
  const fileUrl = waText(metadata?.fileURL, 5000);
  const mimetype = normalizedMediaMime(metadata?.mimetype || snapshot?.media_mimetype) || "application/octet-stream";
  if (!fileUrl) throw new WhatsAppAgentError(502, "A Uazapi não retornou o arquivo recebido.", "WHATSAPP_MEDIA_URL_MISSING");

  const response = await fetchImpl(fileUrl, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new WhatsAppAgentError(502, "Não foi possível baixar a mídia recebida.", "WHATSAPP_MEDIA_DOWNLOAD_FAILED");
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > 25 * 1024 * 1024) {
    throw new WhatsAppAgentError(413, "O arquivo recebido ultrapassa 25 MB.", "WHATSAPP_MEDIA_TOO_LARGE");
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > 25 * 1024 * 1024) {
    throw new WhatsAppAgentError(413, "O arquivo recebido ultrapassa 25 MB.", "WHATSAPP_MEDIA_TOO_LARGE");
  }
  const file = new File([buffer], safeMediaFilename(snapshot, mimetype), { type: mimetype });
  return { file, mimetype, fileUrl };
}

async function persistAndExtractFinancialDocument(file: File, deps: AgentDependencies) {
  if (!deps.uploadPrivateFile || !deps.createSignedFileUrl || !deps.extractUploadedFile) {
    throw new WhatsAppAgentError(503, "A análise privada de documentos não está disponível.", "WHATSAPP_DOCUMENT_PIPELINE_UNAVAILABLE");
  }
  const uploaded = await deps.uploadPrivateFile(file);
  const fileUri = waText(uploaded?.file_uri, 5000);
  if (!fileUri) throw new WhatsAppAgentError(502, "Não foi possível armazenar o comprovante com segurança.", "WHATSAPP_DOCUMENT_UPLOAD_FAILED");
  const signed = await deps.createSignedFileUrl(fileUri, 900);
  const signedUrl = waText(signed?.signed_url, 5000);
  if (!signedUrl) throw new WhatsAppAgentError(502, "Não foi possível preparar o comprovante para análise.", "WHATSAPP_DOCUMENT_SIGN_FAILED");
  const extracted = await deps.extractUploadedFile(signedUrl, FINANCIAL_DOCUMENT_SCHEMA);
  return { fileUri, extracted: extracted || {} };
}

function explicitPaidInstruction(caption: string) {
  const normalized = normalizeIntent(caption);
  if (/\b(conta a pagar|pendente|a pagar|vencimento|boleto)\b/.test(normalized)) return false;
  if (/\b(ja pag|pago|paga|paguei|saida de caixa|lancar no caixa|lance no caixa)\b/.test(normalized)) return true;
  return null;
}

function explicitFinancialDirection(caption: string, extracted: Record<string, any>) {
  const normalized = normalizeIntent(caption);
  if (/\b(recebi|recebido|recebimento|entrada|conta a receber|cliente pagou|pagamento do cliente|pix recebido)\b/.test(normalized)) return "receber";
  if (/\b(paguei|pagamento|saida|conta a pagar|fornecedor|pix enviado|pix pago)\b/.test(normalized)) return "pagar";
  const extractedDirection = normalizeIntent(extracted?.transaction_direction);
  if (extractedDirection === "received") return "receber";
  if (extractedDirection === "paid") return "pagar";
  return "";
}

function isSettlementDocument(snapshot: any, extracted: Record<string, any>) {
  const caption = normalizeIntent(snapshot?.message_text);
  const type = normalizeIntent(extracted?.document_type);
  return /\b(dar baixa|baixa|recebi|recebimento|paguei|pagamento|pix)\b/.test(caption)
    || ["receipt", "payment_proof"].includes(type);
}

function financialCounterparty(snapshot: any, extracted: Record<string, any>) {
  return waText(extracted?.counterparty_name || extracted?.vendor_name, 180)
    || waText(snapshot?.message_text, 180);
}

function buildSettlementAction(
  direction: "receber" | "pagar",
  selected: any,
  fileUri: string,
  extracted: Record<string, any>,
  now: Date,
  counterparty = "",
) {
  const amount = Number(extracted?.amount || 0);
  const paymentMethod = normalizePaymentMethod(extracted?.payment_method) || "pix";
  const documentDate = validIsoDate(extracted?.document_date);
  const paymentDate = validIsoDate(extracted?.payment_date) || documentDate || fortalezaDate(now);
  const privateReference = `base44-private:${fileUri}`;
  const balance = Number(selected?.saldo_aberto || 0);
  const remaining = Math.max(0, Math.round((balance - amount + Number.EPSILON) * 100) / 100);
  const clientLabel = waText(selected?.cliente_nome || counterparty || selected?.registro_financeiro, 180);
  return {
    operation: "settle",
    entity: "Financeiro",
    id: waText(selected?.id, 160),
    data: {
      valor: amount,
      data_pagamento: paymentDate,
      metodo_pagamento: paymentMethod,
      comprovante_url: privateReference,
      observacao: `Comprovante recebido pelo WhatsApp${waText(extracted?.reference_number, 100) ? ` · ref. ${waText(extracted.reference_number, 100)}` : ""}.`,
    },
    confirmMessage: direction === "receber"
      ? `Confirma dar baixa de ${money(amount)} no recebimento de ${clientLabel}? Saldo atual ${money(balance)}; após a baixa, ${money(remaining)}.`
      : `Confirma dar baixa de ${money(amount)} no pagamento de ${clientLabel}? Saldo atual ${money(balance)}; após a baixa, ${money(remaining)}.`,
  };
}

async function settlementActionFromDocument(
  snapshot: any,
  fileUri: string,
  extracted: Record<string, any>,
  profile: any,
  entities: any,
  deps: AgentDependencies,
  now: Date,
) {
  if (!isSettlementDocument(snapshot, extracted)) return { status: "not_settlement" as const };
  const direction = explicitFinancialDirection(waText(snapshot?.message_text, 1000), extracted);
  if (!direction) return { status: "needs_direction" as const };

  const amount = Number(extracted?.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) return { status: "incomplete" as const };
  const counterparty = financialCounterparty(snapshot, extracted);
  const search = await invokeMCP({
    operation: "find_open_financial",
    direction,
    client_query: counterparty,
    amount,
    limit: 20,
  }, profile, entities, deps, now);
  if (!search.ok) return { status: "lookup_failed" as const, error: waText(search.data?.error, 400) };
  const candidates = Array.isArray(search.data?.candidates) ? search.data.candidates : [];
  const eligible = candidates.filter((item: any) => Number(item?.saldo_aberto || 0) + 0.009 >= amount);
  const exact = eligible.filter((item: any) => item?.amount_match === true);
  const selected = eligible.length === 1 ? eligible[0] : exact.length === 1 ? exact[0] : null;

  if (!selected) {
    return {
      status: eligible.length ? "ambiguous" as const : "not_found" as const,
      direction,
      counterparty,
      candidates: eligible.slice(0, 5),
    };
  }

  return {
    status: "ready" as const,
    action: buildSettlementAction(direction, selected, fileUri, extracted, now, counterparty),
  };
}

function financialActionFromDocument(snapshot: any, fileUri: string, extracted: Record<string, any>, now: Date) {
  const amount = Number(extracted?.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const confidence = Number(extracted?.confidence || 0);
  if (Number.isFinite(confidence) && confidence > 0 && confidence < 0.55) return null;

  const caption = waText(snapshot?.message_text, 1000);
  const instructedPaid = explicitPaidInstruction(caption);
  const paid = instructedPaid === null ? extracted?.is_paid === true : instructedPaid;
  const vendor = waText(extracted?.vendor_name, 180) || "Fornecedor não identificado";
  const description = waText(extracted?.description, 320) || waText(extracted?.document_type, 80) || "Documento recebido pelo WhatsApp";
  const category = waText(extracted?.category, 120) || "Despesa";
  const paymentMethod = normalizePaymentMethod(extracted?.payment_method);
  const documentDate = validIsoDate(extracted?.document_date);
  const paymentDate = validIsoDate(extracted?.payment_date) || documentDate || fortalezaDate(now);
  const dueDate = validIsoDate(extracted?.due_date) || documentDate;
  const messageId = waText(snapshot?.message_id, 120);
  const privateReference = `base44-private:${fileUri}`;
  const common = {
    registro_financeiro: `${paid ? "Despesa paga" : "Conta a pagar"} | ${vendor}`.slice(0, 240),
    tipo_movimento: "saida",
    origem_lancamento: "manual",
    categoria: category,
    favorecido: vendor,
    descricao: description,
    observacoes: `Documento recebido pelo WhatsApp${waText(extracted?.reference_number, 100) ? ` · ref. ${waText(extracted.reference_number, 100)}` : ""}.`,
    dre_classificacao: "automatico",
    total_previsto: amount,
    valor_mensal: 0,
    verba_anuncio: 0,
    metodo_pagamento: paymentMethod,
    comprovante_url: privateReference,
    chave_idempotencia: `whatsapp:document:${messageId}`,
  };
  const data = paid
    ? {
        ...common,
        natureza: "saida_avulsa",
        status_pagamento: "pago",
        saude_financeira: "em_dia",
        data_pagamento: paymentDate,
        data_vencimento: paymentDate,
        dias_para_vencer: 0,
        total_baixado: amount,
        saldo_aberto: 0,
      }
    : {
        ...common,
        natureza: "conta_pagar",
        status_pagamento: "pendente",
        saude_financeira: "em_dia",
        data_pagamento: "",
        data_vencimento: dueDate,
        total_baixado: 0,
        saldo_aberto: amount,
      };
  return {
    operation: "create",
    entity: "Financeiro",
    id: "",
    data,
    confirmMessage: paid
      ? `Confirma registrar saída de caixa de ${money(amount)} para ${vendor}, como paga em ${brDate(paymentDate)}?`
      : `Confirma criar conta a pagar de ${money(amount)} para ${vendor}${dueDate ? `, vencendo em ${brDate(dueDate)}` : ""}?`,
  };
}

async function invokeMCP(
  payload: Record<string, unknown>,
  profile: any,
  entities: any,
  deps: AgentDependencies,
  now: Date,
) {
  const fakeClient = delegatedClient(profile, entities);
  const authorized = deps.runAuthorized || handleAuthorizedData;
  const delegate = (request: Request) => authorized(request, {
    createClient: () => fakeClient,
    now: () => now,
  });
  const runner = deps.runMCP || handleMCP;
  return responseData(await runner(internalRequest(payload), { delegate, now: () => now }));
}

function fortalezaDate(now: Date, offsetDays = 0) {
  const shifted = new Date(now.getTime() + offsetDays * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(shifted);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function normalizeIntent(value: unknown) {
  return String(value || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim();
}

function isNexIntroductionIntent(message: string) {
  const text = normalizeIntent(message).replace(/[?!.,;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return false;
  return [
    /^(?:oi\s+)?(?:pra|para) que (?:voce|vc) serve\b/,
    /^(?:oi\s+)?(?:pra|para) que serve$/,
    /^(?:oi\s+)?o que (?:voce|vc) faz\b/,
    /^(?:oi\s+)?como (?:que )?(?:voce|vc) funciona\b/,
    /^(?:oi\s+)?como funciona$/,
    /^(?:oi\s+)?como funciona (?:o )?(?:nex|next os|sistema)\b/,
    /^(?:oi\s+)?(?:pra|para) que serve (?:o )?(?:nex|next os|sistema)\b/,
    /^(?:oi\s+)?o que (?:e|eh) (?:o )?(?:nex|next os)\b/,
    /^(?:oi\s+)?como (?:voce|vc) pode me ajudar\b/,
    /^(?:oi\s+)?(?:(?:voce|vc)\s+)?(?:pode|consegue) me (?:dar|da) (?:uma )?orientacao\b/,
    /^(?:oi\s+)?quais (?:sao )?(?:suas|as) (?:funcoes|atribuicoes|capacidades)\b/,
    /^(?:oi\s+)?me (?:explica|explique|orienta|oriente) (?:sobre )?(?:o )?(?:nex|next os|sistema)\b/,
  ].some((pattern) => pattern.test(text));
}

function nexIntroduction(profile: any) {
  const role = normalizeIntent(profile?.papel);
  const roleExamples = role === "producao"
    ? [
      "• tarefas, entregáveis, ciclos e agenda;",
      "• atrasos, prioridades e responsáveis da produção;",
      "• orientações sobre o fluxo operacional do Next OS.",
    ]
    : role === "comercial"
      ? [
        "• clientes e informações comerciais permitidas pelo seu perfil;",
        "• orientação sobre cadastro e organização do atendimento;",
        "• consultas e ajustes comerciais autorizados no Next OS.",
      ]
      : role === "financeiro"
        ? [
          "• contas, vencimentos e situação financeira visível para o seu perfil;",
          "• pendências e lançamentos que precisam de atenção;",
          "• orientação sobre os fluxos financeiros do Next OS.",
        ]
        : [
          "• visão geral da operação, clientes, ciclos, tarefas, entregáveis e agenda;",
          "• financeiro e contratos, além de atrasos, prioridades e responsáveis;",
          "• orientação sobre como usar e organizar o Next OS.",
        ];

  return [
    "👋 *Sou o Nex.*",
    "Consulto e opero o Next OS pelo WhatsApp, respeitando as permissões do seu perfil.",
    "",
    "📌 *Posso:*",
    ...roleExamples.slice(0, 2),
    "• preparar alterações; ações sensíveis pedem sua confirmação.",
    "",
    "Ex.: *“Nex, o que está atrasado?”* ou *“Nex, resumo da operação.”*",
  ].join("\n");
}

function readIntent(message: string, now: Date) {
  const text = normalizeIntent(message);
  const mutationIntent = /\b(crie|criar|agende|agendar|reagende|reagendar|mude|mudar|altere|alterar|atualize|atualizar|cancele|cancelar|arquive|arquivar|marque|remarque|baixar|baixa|registre|registrar|lance|lancar|recebi|paguei)\b/.test(text)
    || /\bdar\s+baixa\b/.test(text);
  if (!mutationIntent && (/\bagenda\b|compromiss|reunioes|reuniao|gravacoes|gravacao/.test(text))) {
    const date = /amanha/.test(text) ? fortalezaDate(now, 1) : /hoje/.test(text) ? fortalezaDate(now) : fortalezaDate(now);
    return { operation: "list_agenda", date, limit: 30 };
  }
  if (/tarefa/.test(text) && /atrasad|vencid/.test(text)) return { operation: "list_overdue_tasks", limit: 30 };
  if (/entregavel/.test(text) && /pendent|atrasad/.test(text)) return { operation: "list_pending_deliverables", overdue_only: /atrasad/.test(text), limit: 30 };
  if (!mutationIntent && /\bfinanceir|contas? a receber|inadimpl|quanto.*receber|valores? em aberto/.test(text)) return { operation: "financial_summary" };
  if (/\bclientes?\b/.test(text) && /listar|lista|quais|mostrar|mostre|tenho/.test(text)) return { operation: "list_clients", limit: 30 };
  if (/\bciclos?\b/.test(text) && /listar|lista|quais|mostrar|mostre|ativos/.test(text)) return { operation: "list_cycles", limit: 30 };
  if (/resumo.*empresa|resumo.*operacao|como.*operacao|visao geral/.test(text)) return { operation: "company_summary" };
  return null;
}

function brDate(value: unknown) {
  const date = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

function money(value: unknown) {
  const amount = Number(value || 0);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(amount)
    : "R$ 0,00";
}

function isMarkdownTableRow(line: string) {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.includes("|");
}

function markdownTableCells(line: string) {
  return line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
}

function isMarkdownTableSeparator(line: string) {
  const cells = markdownTableCells(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function formatWhatsAppMessage(value: unknown) {
  const source = waText(value, 12000).replace(/\r\n/g, "\n").trim();
  if (!source) return "";

  const lines = source.split("\n");
  const output: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (isMarkdownTableRow(line) && index + 1 < lines.length && isMarkdownTableSeparator(lines[index + 1])) {
      const headers = markdownTableCells(line);
      index += 2;
      let rowNumber = 1;
      while (index < lines.length && isMarkdownTableRow(lines[index])) {
        const cells = markdownTableCells(lines[index]);
        if (headers.length <= 2) {
          const label = cells[0] || headers[0] || "Item";
          const valueCell = cells[1] || "";
          output.push(("• *" + label + ":* " + valueCell).trim());
        } else {
          const primary = [cells[0], cells[1]].filter(Boolean).join(" — ");
          output.push("*" + rowNumber + ". " + (primary || "Item") + "*");
          for (let cellIndex = 2; cellIndex < headers.length; cellIndex += 1) {
            const cellValue = cells[cellIndex];
            if (!cellValue) continue;
            output.push("• " + headers[cellIndex] + ": " + cellValue);
          }
          output.push("");
          rowNumber += 1;
        }
        index += 1;
      }
      index -= 1;
      continue;
    }

    const normalized = line
      .replace(/^#{1,6}\s*(.+)$/g, "*$1*")
      .replace(/\*\*(.+?)\*\*/g, "*$1*")
      .replace(/^\s*[-*]\s+/g, "• ")
      .replace(/^\s*\|\s*/g, "")
      .replace(/\s*\|\s*$/g, "");

    output.push(normalized);
  }

  return output
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function splitWhatsAppReply(value: unknown, maxLength = 900, maxParts = 4) {
  const formatted = formatWhatsAppMessage(value);
  if (!formatted) return [];
  if (formatted.length <= maxLength) return [formatted];

  const parts: string[] = [];
  let remaining = formatted;
  while (remaining && parts.length < maxParts) {
    if (remaining.length <= maxLength) {
      parts.push(remaining.trim());
      remaining = "";
      break;
    }
    let cut = remaining.lastIndexOf("\n\n", maxLength);
    if (cut < Math.floor(maxLength * 0.45)) cut = remaining.lastIndexOf("\n", maxLength);
    if (cut < Math.floor(maxLength * 0.45)) cut = remaining.lastIndexOf(" ", maxLength);
    if (cut < Math.floor(maxLength * 0.45)) cut = maxLength;
    const part = remaining.slice(0, cut).trim();
    if (part) parts.push(part);
    remaining = remaining.slice(cut).trim();
  }

  if (remaining && parts.length) {
    const last = parts.length - 1;
    const suffix = "\n\n↳ Há mais detalhes. Peça para continuar.";
    if (parts[last].length + suffix.length <= maxLength) parts[last] += suffix;
  }
  return parts;
}
function formatMCPRead(operation: string, data: Record<string, any>) {
  if (operation === "list_agenda") {
    const rows = Array.isArray(data.agenda) ? data.agenda : [];
    if (!rows.length) return `Nenhum compromisso encontrado para ${brDate(data.date)}.`;
    return [
      `📅 *Agenda — ${brDate(data.date)}*`,
      "",
      ...rows.slice(0, 4).map((item: any) => {
        const time = waText(item?.hora_inicio, 20) || "--:--";
        const end = waText(item?.hora_fim, 20);
        const place = waText(item?.local, 100);
        const context = [waText(item?.cliente_nome, 100), waText(item?.ciclo_nome || item?.projeto_nome, 100)].filter(Boolean).join(" · ");
        return `• ${time}${end ? `–${end}` : ""} · ${waText(item?.titulo, 120)}${context ? ` · ${context}` : ""}${place ? ` · ${place}` : ""}`;
      }),
      ...(rows.length > 4 ? [`+${rows.length - 4} outro(s). Peça detalhes se quiser.`] : []),
    ].join("\n");
  }
  if (operation === "list_overdue_tasks") {
    const rows = Array.isArray(data.overdue_tasks) ? data.overdue_tasks : [];
    if (!rows.length) return "Você não tem tarefas atrasadas visíveis no seu perfil.";
    return [
      "⏰ *Tarefas atrasadas*",
      `*Total:* ${rows.length}`,
      "",
      ...rows.slice(0, 4).map((item: any) => { const context = [waText(item?.cliente_nome, 100), waText(item?.ciclo_nome || item?.projeto_nome, 100)].filter(Boolean).join(" · "); return `• ${waText(item?.titulo, 120)}${context ? ` · ${context}` : ""} · ${brDate(item?.prazo)}`; }),
      ...(rows.length > 4 ? ["", `↳ +${rows.length - 4} outra(s). Peça detalhes se quiser.`] : []),
    ].join("\n");
  }
  if (operation === "list_pending_deliverables") {
    const rows = Array.isArray(data.pending_deliverables) ? data.pending_deliverables : [];
    if (!rows.length) return "Não encontrei entregáveis pendentes nesse filtro.";
    return [
      "📦 *Entregáveis pendentes*",
      `*Total:* ${rows.length}`,
      "",
      ...rows.slice(0, 4).map((item: any) => { const context = [waText(item?.cliente_nome, 100), waText(item?.ciclo_nome || item?.projeto_nome, 100)].filter(Boolean).join(" · "); return `• ${waText(item?.nome_peca || item?.tema_titulo, 120)}${context ? ` · ${context}` : ""} · ${waText(item?.status_da_peca, 50) || "pendente"}`; }),
      ...(rows.length > 4 ? ["", `↳ +${rows.length - 4} outro(s). Peça detalhes se quiser.`] : []),
    ].join("\n");
  }
  if (operation === "financial_summary") {
    return [
      "💰 *Resumo financeiro*",
      "",
      `• Em aberto: ${money(data.open_total)} (${Number(data.open_count || 0)} lançamento(s))`,
      `• Em atraso: ${money(data.overdue_total)} (${Number(data.overdue_count || 0)} lançamento(s))`,
    ].join("\n");
  }
  if (operation === "list_clients") {
    const rows = Array.isArray(data.clients) ? data.clients : [];
    if (!rows.length) return "Não encontrei clientes visíveis no seu perfil.";
    return [
      "👥 *Clientes*",
      `*Total:* ${rows.length}`,
      "",
      ...rows.slice(0, 4).map((item: any) => `• ${waText(item?.nome, 120)} · ${waText(item?.status, 40)}`),
      ...(rows.length > 4 ? ["", `↳ +${rows.length - 4} outro(s). Peça detalhes se quiser.`] : []),
    ].join("\n");
  }
  if (operation === "list_cycles") {
    const rows = Array.isArray(data.cycles) ? data.cycles : [];
    if (!rows.length) return "Não encontrei ciclos visíveis no seu perfil.";
    return [
      "🔄 *Ciclos*",
      `*Total:* ${rows.length}`,
      "",
      ...rows.slice(0, 4).map((item: any) => `• ${waText(item?.ciclo_periodo || item?.ciclo_nome || item?.nome_ciclo, 120)}${item?.cliente_nome ? ` · ${waText(item.cliente_nome, 100)}` : ""} · ${waText(item?.status_do_ciclo, 50)}`),
      ...(rows.length > 4 ? ["", `↳ +${rows.length - 4} outro(s). Peça detalhes se quiser.`] : []),
    ].join("\n");
  }
  if (operation === "company_summary") {
    return [
      "📊 *Resumo da operação*",
      "",
      `• Clientes ativos: ${Number(data?.clients?.active || 0)}`,
      `• Ciclos ativos: ${Number(data?.cycles?.active || 0)}`,
      `• Tarefas em aberto: ${Number(data?.tasks?.open || 0)} · atrasadas: ${Number(data?.tasks?.overdue || 0)}`,
      `• Entregáveis pendentes: ${Number(data?.deliverables?.pending || 0)}`,
    ].join("\n");
  }
  return "Consulta concluída.";
}

function normalizeAction(input: any) {
  const operationRaw = normalizeIntent(input?.operation);
  const operation = ["criar", "create", "adicionar"].includes(operationRaw) ? "create"
    : ["atualizar", "editar", "alterar", "update"].includes(operationRaw) ? "update"
    : ["arquivar", "archive", "delete", "excluir"].includes(operationRaw) ? "archive"
    : ["settle", "baixar", "baixa", "dar_baixa"].includes(operationRaw) ? "settle"
    : ["repeat", "repetir", "recorrente", "recorrencia"].includes(operationRaw) ? "repeat"
    : operationRaw;
  let data: Record<string, unknown> = {};
  try {
    const parsed = typeof input?.data_json === "string" ? JSON.parse(input.data_json || "{}") : input?.data;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
  } catch {
    data = {};
  }
  return {
    operation,
    entity: waText(input?.entity, 80),
    id: waText(input?.id, 160),
    data,
    confirmMessage: waText(input?.confirm_message || input?.confirmMessage, 500),
  };
}

function nexInstructionConfirmMessage(action: any) {
  const operation = String(action?.operation || "").toLowerCase();
  const instruction = waText(action?.data?.instrucao, 220);
  const preview = instruction ? ` “${instruction}”` : "";
  if (operation === "create") return `Salvar esta orientação como aprendizado permanente do Nex?${preview}`;
  if (operation === "update") return `Atualizar esta orientação permanente do Nex?${preview}`;
  return "Remover esta orientação do aprendizado ativo do Nex?";
}

function isConfirmation(value: string) {
  return ["confirmar", "confirmo", "confirmar comando", "sim confirmar", "sim, confirmar"].includes(normalizeIntent(value));
}

function isCancellation(value: string) {
  return ["cancelar", "cancela", "cancelar comando", "nao confirmar"].includes(normalizeIntent(value));
}

function nexWakeWord(value: string) {
  const original = waText(value, 8000).trim();
  if (!original) return { activated: false, command: "" };
  const match = original.match(/^(?:ei\s+)?nex\b(?:\s*[:,;.!?\-]\s*|\s+|$)/i);
  if (!match) return { activated: false, command: original };
  const command = original.slice(match[0].length).replace(/^[\s,:;.!?\-]+/, "").trim();
  return { activated: true, command };
}

async function pendingCommand(entities: any, empresaId: string, profileId: string, chatPhone: string, now: Date) {
  const rows = await entities.WhatsAppPendingCommand.filter({
    empresa_id: empresaId,
    usuario_acesso_id: profileId,
    chat_phone: chatPhone,
    status: "pending_confirmation",
  }, "-created_at", 20).catch(() => []);
  const list = Array.isArray(rows) ? rows : [];
  for (const item of list) {
    const expires = Date.parse(String(item?.expires_at || ""));
    if (Number.isFinite(expires) && expires > now.getTime()) return item;
    if (item?.id) await entities.WhatsAppPendingCommand.update(item.id, { status: "expired" }).catch(() => undefined);
  }
  return null;
}

function compactFinancialExtracted(extracted: Record<string, any>) {
  return {
    document_type: waText(extracted?.document_type, 80),
    vendor_name: waText(extracted?.vendor_name, 180),
    counterparty_name: waText(extracted?.counterparty_name, 180),
    transaction_direction: waText(extracted?.transaction_direction, 30),
    amount: Number(extracted?.amount || 0),
    document_date: validIsoDate(extracted?.document_date),
    due_date: validIsoDate(extracted?.due_date),
    payment_date: validIsoDate(extracted?.payment_date),
    payment_method: waText(extracted?.payment_method, 80),
    is_paid: extracted?.is_paid === true,
    description: waText(extracted?.description, 320),
    category: waText(extracted?.category, 120),
    reference_number: waText(extracted?.reference_number, 100),
    confidence: Number(extracted?.confidence || 0),
  };
}

function compactFinancialCandidates(candidates: any[]) {
  return (Array.isArray(candidates) ? candidates : []).slice(0, 5).map((item: any) => ({
    id: waText(item?.id, 160),
    cliente_id: waText(item?.cliente_id, 160),
    cliente_nome: waText(item?.cliente_nome, 180),
    registro_financeiro: waText(item?.registro_financeiro, 240),
    natureza: waText(item?.natureza, 80),
    status_pagamento: waText(item?.status_pagamento, 80),
    data_vencimento: validIsoDate(item?.data_vencimento),
    total_previsto: Number(item?.total_previsto || 0),
    total_baixado: Number(item?.total_baixado || 0),
    saldo_aberto: Number(item?.saldo_aberto || 0),
    amount_match: item?.amount_match === true,
  })).filter((item: any) => item.id);
}

function financialClarificationContext(pending: any) {
  try {
    const parsed = JSON.parse(String(pending?.actions_json || "[]"));
    const context = Array.isArray(parsed) ? parsed[0] : null;
    return context?.kind === "financial_clarification" ? context : null;
  } catch {
    return null;
  }
}

async function createFinancialClarificationPending(
  entities: any,
  input: {
    empresaId: string;
    profileId: string;
    userId: string;
    connectionId: string;
    chatPhone: string;
    sourceEventId: string;
    commandId: string;
    prompt: string;
    question: string;
    context: Record<string, any>;
  },
  now: Date,
) {
  return entities.WhatsAppPendingCommand.create({
    empresa_id: input.empresaId,
    usuario_acesso_id: input.profileId,
    user_id: input.userId,
    connection_id: input.connectionId,
    chat_phone: input.chatPhone,
    source_event_id: input.sourceEventId,
    command_id: input.commandId,
    actions_json: JSON.stringify([{ kind: "financial_clarification", ...input.context }]),
    prompt: input.prompt,
    confirm_message: input.question,
    status: "pending_confirmation",
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
    executed_at: "",
    last_error: "",
  });
}

function clarificationOptions(candidates: any[]) {
  return compactFinancialCandidates(candidates).map((item: any, index: number) => {
    const label = waText(item?.cliente_nome || item?.registro_financeiro, 160) || "Conta";
    const due = item?.data_vencimento ? ` · venc. ${brDate(item.data_vencimento)}` : "";
    return `${index + 1}. ${label}${due} · saldo ${money(item?.saldo_aberto)}`;
  });
}

function candidateFromClarification(message: string, candidates: any[]) {
  const rows = compactFinancialCandidates(candidates);
  const numeric = normalizeIntent(message).match(/^opcao\s*(\d+)$|^(\d+)$/);
  const position = Number(numeric?.[1] || numeric?.[2] || 0);
  if (position >= 1 && position <= rows.length) return rows[position - 1];

  const normalizedMessage = normalizeIntent(message);
  const byDate = rows.filter((item: any) => {
    if (!item?.data_vencimento) return false;
    const br = normalizeIntent(brDate(item.data_vencimento));
    const dayMonth = br.slice(0, 5);
    return normalizedMessage.includes(br) || normalizedMessage.includes(dayMonth);
  });
  return byDate.length === 1 ? byDate[0] : null;
}

async function resolveFinancialClarification(
  message: string,
  context: any,
  profile: any,
  entities: any,
  deps: AgentDependencies,
  now: Date,
) {
  const extracted = compactFinancialExtracted(context?.extracted || {});
  const fileUri = waText(context?.file_uri, 5000);
  const amount = Number(extracted.amount || 0);
  if (!fileUri || !Number.isFinite(amount) || amount <= 0) {
    return { status: "invalid" as const, question: "Perdi o contexto do comprovante. Envie o arquivo novamente; nenhum lançamento foi feito." };
  }

  let direction = context?.direction === "receber" || context?.direction === "pagar"
    ? context.direction
    : explicitFinancialDirection(message, { ...extracted, transaction_direction: "unknown" });
  if (!direction) {
    return {
      status: "needs_direction" as const,
      context: { ...context, extracted, file_uri: fileUri },
      question: "Ainda preciso saber: esse comprovante é um recebimento de cliente ou um pagamento feito a fornecedor?",
    };
  }

  const storedCandidates = compactFinancialCandidates(context?.candidates || []);
  const selectedStored = storedCandidates.length ? candidateFromClarification(message, storedCandidates) : null;
  if (selectedStored && Number(selectedStored.saldo_aberto || 0) + 0.009 >= amount) {
    return {
      status: "ready" as const,
      action: buildSettlementAction(direction, selectedStored, fileUri, extracted, now, waText(context?.counterparty, 180)),
    };
  }

  const query = waText(context?.counterparty, 180) || waText(message, 300);
  const search = await invokeMCP({
    operation: "find_open_financial",
    direction,
    client_query: query,
    amount,
    limit: 20,
  }, profile, entities, deps, now);
  if (!search.ok) {
    return {
      status: "lookup_failed" as const,
      question: waText(search.data?.error, 400) || "Não consegui consultar as contas abertas agora. Nenhum lançamento foi feito.",
    };
  }

  const candidates = compactFinancialCandidates(Array.isArray(search.data?.candidates) ? search.data.candidates : []);
  const eligible = candidates.filter((item: any) => Number(item?.saldo_aberto || 0) + 0.009 >= amount);
  const exact = eligible.filter((item: any) => item?.amount_match === true);
  const selected = eligible.length === 1 ? eligible[0] : exact.length === 1 ? exact[0] : null;
  if (selected) {
    return {
      status: "ready" as const,
      action: buildSettlementAction(direction, selected, fileUri, extracted, now, waText(context?.counterparty, 180) || query),
    };
  }

  if (eligible.length) {
    const options = clarificationOptions(eligible);
    return {
      status: "ambiguous" as const,
      context: {
        ...context,
        direction,
        counterparty: waText(context?.counterparty, 180) || query,
        extracted,
        file_uri: fileUri,
        candidates: eligible,
      },
      question: [
        `Encontrei mais de uma conta aberta para a baixa de ${money(amount)}.`,
        ...options,
        "",
        "Responda com o número da opção ou com o vencimento. Não lancei nada ainda.",
      ].join("\n"),
    };
  }

  return {
    status: "not_found" as const,
    context: {
      ...context,
      direction,
      counterparty: "",
      extracted,
      file_uri: fileUri,
      candidates: [],
    },
    question: `Não encontrei uma ${direction === "receber" ? "conta a receber" : "conta a pagar"} aberta que corresponda a ${money(amount)}. Informe o nome do cliente/fornecedor ou o vencimento da conta. Não lancei nada ainda.`,
  };
}

async function executeConfirmedActions(
  pending: any,
  profile: any,
  entities: any,
  deps: AgentDependencies,
  now: Date,
) {
  let actions: any[] = [];
  try {
    const parsed = JSON.parse(String(pending?.actions_json || "[]"));
    actions = Array.isArray(parsed) ? parsed : [];
  } catch {
    actions = [];
  }
  if (!actions.length) throw new WhatsAppAgentError(409, "A confirmação não possui ações válidas.", "WHATSAPP_PENDING_ACTIONS_INVALID");

  const results: string[] = [];
  for (let index = 0; index < actions.length; index += 1) {
    const action = normalizeAction(actions[index]);
    if (!["create", "update", "archive", "settle", "repeat"].includes(action.operation) || !action.entity) {
      results.push("• Uma ação inválida foi ignorada.");
      continue;
    }
    const commandId = `whatsapp-${waText(pending.command_id, 80)}-${index}`.slice(0, 120);
    if (action.entity === "NexInstrucao") {
      const runner = deps.runAI || handleNextosAI;
      const response = await runner(internalRequest({
        operation: "manage_nex_instruction",
        action: action.operation,
        id: action.id || undefined,
        data: action.data || {},
        commandId,
      }), {
        createClient: () => delegatedClient(profile, entities),
        fetch: deps.fetchImpl || fetch,
        envGet: deps.envGet || Deno.env.get,
      });
      const outcome = await responseData(response);
      if (outcome.ok) {
        const replay = outcome.data?.idempotentReplay === true ? " (já estava processada)" : "";
        const duplicate = outcome.data?.duplicate === true;
        const message = action.operation === "archive"
          ? "• ✅ Orientação removida do aprendizado ativo do Nex."
          : action.operation === "update"
            ? "• ✅ Aprendizado permanente do Nex atualizado."
            : duplicate
              ? "• ✅ Essa orientação já fazia parte do aprendizado do Nex."
              : "• ✅ Nex aprendeu esta orientação para as próximas conversas.";
        results.push(`${message}${replay}`);
      } else {
        results.push(`• ❌ Aprendizado do Nex: ${waText(outcome.data?.error, 300) || "não foi possível salvar a orientação"}.`);
      }
      continue;
    }
    let mode = action.operation === "archive" || action.operation === "repeat" || action.entity === "Financeiro" || action.entity === "Contrato"
      ? "sensitive"
      : "operational";
    const payload: Record<string, unknown> = {
      mode,
      resource: action.entity,
      action: action.operation,
      id: action.id,
      data: action.data,
      command_id: commandId,
      reason: "Comando confirmado pelo usuário via WhatsApp.",
      ...(mode === "sensitive" ? { confirmed: true } : {}),
    };
    let outcome = await invokeMCP(payload, profile, entities, deps, now);
    const retrySensitive = !outcome.ok
      && ["MCP_CONFIRMATION_REQUIRED", "MCP_RESOURCE_NOT_ALLOWED", "MCP_ACTION_NOT_ALLOWED"].includes(String(outcome.data?.code || ""));
    if (retrySensitive) {
      mode = "sensitive";
      outcome = await invokeMCP({ ...payload, mode, confirmed: true }, profile, entities, deps, now);
    }
    if (outcome.ok) {
      const replay = outcome.data?.idempotentReplay === true ? " (já estava processada)" : "";
      results.push(`• ✅ ${action.entity} ${action.operation === "create" ? "criado" : action.operation === "archive" ? "arquivado" : action.operation === "settle" ? "baixado" : action.operation === "repeat" ? "repetido em série" : "atualizado"}${replay}.`);
    } else {
      results.push(`• ❌ ${action.entity}: ${waText(outcome.data?.error, 300) || "não foi possível executar"}.`);
    }
  }
  return results.join("\n");
}

async function runCentralAgent(
  message: string,
  sourceEvent: any,
  profile: any,
  entities: any,
  deps: AgentDependencies,
  now: Date,
) {
  const runner = deps.runAI || handleNextosAI;
  const fakeClient = delegatedClient(profile, entities);
  const reference = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Fortaleza",
    dateStyle: "full",
    timeStyle: "short",
  }).format(now);
  const jobId = `whatsapp:${waText(sourceEvent?.correlation_id || sourceEvent?.id, 90)}`.slice(0, 110);
  const response = await runner(internalRequest({
    operation: "central_operacional",
    empresaId: waText(profile?.empresa_id, 120),
    jobId,
    responseMode: "concise",
    channel: "whatsapp",
    messages: [{
      role: "user",
      content: [
        `Ref. ${reference}. WhatsApp: ${message}`,
        "",
        "FORMATO WHATSAPP:",
        "- Use o padrão de relatório mobile do Next OS: título principal com 1 emoji + *negrito*, depois uma linha curta de contexto quando fizer sentido.",
        "- Cada seção deve ter no máximo 1 emoji e o título sempre em *negrito* (ex.: 📌 *Prioridades*, 💰 *Financeiro*, 📅 *Agenda*).",
        "- Não coloque emoji em cada bullet. Use poucos emojis, apenas para separar visualmente os blocos.",
        "- Responda curto por padrão: normalmente 2 a 6 linhas.",
        "- Comece pela resposta direta; evite introduções e explicações repetidas.",
        "- Separe as seções com uma linha em branco e use bullets simples com •.",
        "- Em relatórios/listas, mostre no máximo 4 itens mais relevantes por vez, com status, responsável, prazo ou prioridade somente quando ajudarem a decidir.",
        "- Se houver muita informação, organize em blocos curtos separados por linha em branco; o WhatsApp pode enviar esses blocos em 2 a 4 mensagens sequenciais.",
        "- Se houver mais registros, informe quantos ficaram fora e ofereça detalhar.",
        "- Não use tabela Markdown nem parágrafo longo.",
        "- Em consulta sem alteração, não escreva 'sem ação executada' nem mensagens técnicas equivalentes.",
      ].join("\n"),
    }],
  }), {
    createClient: () => fakeClient,
    fetch: deps.fetchImpl || fetch,
    envGet: deps.envGet || Deno.env.get,
  });
  return responseData(response);
}

async function sendTyping(
  entities: any,
  empresaId: string,
  connectionId: string,
  chatPhone: string,
  deps: AgentDependencies,
  delay = 6500,
) {
  try {
    const fetchImpl = deps.fetchImpl || fetch;
    const credentials = await connectionCredentials(entities, empresaId, connectionId, deps);
    if (!credentials.baseUrl || !credentials.token) return;
    await uazapiJson(fetchImpl, `${credentials.baseUrl}/message/presence`, {
      method: "POST",
      token: credentials.token,
      body: JSON.stringify({ number: chatPhone, presence: "composing", delay }),
    });
  } catch (error) {
    console.warn("whatsapp_typing_presence_failed", error instanceof Error ? error.message : String(error));
  }
}

async function sendReply(
  entities: any,
  empresaId: string,
  connectionId: string,
  chatPhone: string,
  message: string,
  deps: AgentDependencies,
) {
  const envGet = deps.envGet || Deno.env.get;
  const fetchImpl = deps.fetchImpl || fetch;
  let connection = connectionId ? await entities.WhatsAppConnection.get(connectionId).catch(() => null) : null;
  if (!connection) connection = await activeWhatsAppConnection(entities, empresaId);
  let baseUrl = "";
  let token = "";
  if (connection?.id) {
    baseUrl = waText(connection.server_url, 1000).replace(/\/+$/, "");
    token = await (deps.decryptToken || decryptConnectionToken)(connection, envGet);
  } else {
    baseUrl = uazapiBaseUrl(envGet);
    token = legacyUazapiInstanceToken(envGet);
  }
  if (!baseUrl || !token) throw new WhatsAppAgentError(503, "A conexão do WhatsApp não está disponível.", "WHATSAPP_REPLY_CONNECTION_UNAVAILABLE");
  const parts = splitWhatsAppReply(message);
  for (const formatted of parts) {
    const delay = Math.min(1200, Math.max(450, Math.round(formatted.length * 1.15)));
    await uazapiJson(fetchImpl, `${baseUrl}/send/text`, {
      method: "POST",
      token,
      body: JSON.stringify({ number: chatPhone, text: waText(formatted, 1200), delay }),
    });
  }
}

async function sendConfirmationPrompt(
  entities: any,
  empresaId: string,
  connectionId: string,
  chatPhone: string,
  message: string,
  deps: AgentDependencies,
) {
  const fetchImpl = deps.fetchImpl || fetch;
  const credentials = await connectionCredentials(entities, empresaId, connectionId, deps);
  if (!credentials.baseUrl || !credentials.token) {
    throw new WhatsAppAgentError(503, "A conexão do WhatsApp não está disponível.", "WHATSAPP_REPLY_CONNECTION_UNAVAILABLE");
  }

  const formatted = formatWhatsAppMessage(message);
  const delay = Math.min(1600, Math.max(700, Math.round(formatted.length * 1.5)));
  try {
    await uazapiJson(fetchImpl, `${credentials.baseUrl}/send/menu`, {
      method: "POST",
      token: credentials.token,
      body: JSON.stringify({
        number: chatPhone,
        type: "button",
        text: waText(formatted, 3200),
        choices: ["Confirmar|CONFIRMAR", "Cancelar|CANCELAR"],
        footerText: "Next OS · ação pendente",
        delay,
      }),
    });
  } catch (error) {
    console.warn("whatsapp_confirmation_button_failed", error instanceof Error ? error.message : String(error));
    await sendReply(
      entities,
      empresaId,
      connectionId,
      chatPhone,
      `${formatted}\n\nResponda: CONFIRMAR ou CANCELAR`,
      deps,
    );
  }
}

async function processOne(
  entities: any,
  sourceEvent: any,
  deps: AgentDependencies,
  now: Date,
) {
  const snapshot = parseJson(sourceEvent?.dados_posteriores);
  const empresaId = waText(sourceEvent?.empresa_id, 120);
  const profileId = waText(snapshot?.authorized_profile_id, 120);
  const chatPhone = normalizeWhatsAppPhone(snapshot?.chat_phone);
  let message = waText(snapshot?.message_text || snapshot?.text_preview, 8000);
  const connectionId = waText(snapshot?.connection_id, 120);
  if (!empresaId || !profileId || !chatPhone) {
    await entities.EventoSistema.update(sourceEvent.id, {
      status_processamento: "ignorado",
      processado_pelo_agente: false,
      erro_processamento: "Mensagem sem contexto suficiente para o agente.",
    });
    return { id: sourceEvent.id, status: "ignored" };
  }

  const profile = await entities.UsuarioAcesso.get(profileId).catch(() => null);
  if (!profile || profile.arquivado === true || profile.status !== "ativo"
    || profile.whatsapp_agente_habilitado !== true
    || String(profile.empresa_id || "") !== empresaId
    || !whatsappPhonesEquivalent(profile.whatsapp_numero_autorizado, snapshot?.chat_phone)) {
    await entities.EventoSistema.update(sourceEvent.id, {
      status_processamento: "ignorado",
      processado_pelo_agente: false,
      erro_processamento: "Autorização do WhatsApp não está mais ativa.",
    });
    return { id: sourceEvent.id, status: "ignored" };
  }

  const company = await entities.Empresa.get(empresaId).catch(() => null);
  if (!company || company.arquivado === true || company.status !== "ativa" || !planHasCapability(company.plano, "whatsapp_agent")) {
    await entities.EventoSistema.update(sourceEvent.id, {
      status_processamento: "ignorado",
      processado_pelo_agente: false,
      erro_processamento: "O plano atual não inclui o agente de IA no WhatsApp.",
    });
    return { id: sourceEvent.id, status: "plan_not_available" };
  }

  const pending = await pendingCommand(entities, empresaId, profileId, chatPhone, now);
  const clarification = pending ? financialClarificationContext(pending) : null;
  const kind = snapshot?.has_media === true ? mediaKind(snapshot) : "";
  let downloaded: { file: File; mimetype: string; fileUrl: string } | null = null;
  let wake = nexWakeWord(message);

  if (kind === "audio") {
    // Áudio precisa ser transcrito para sabermos se "Nex" foi chamado.
    // Nenhum MCP/IA é acionado antes dessa verificação.
    downloaded = await downloadWhatsAppMedia(entities, empresaId, connectionId, snapshot, deps);
    if (!deps.transcribeAudio) {
      throw new WhatsAppAgentError(503, "A transcrição de áudio não está disponível.", "WHATSAPP_AUDIO_TRANSCRIPTION_UNAVAILABLE");
    }
    const transcript = await deps.transcribeAudio(downloaded.file, profile);
    message = [message, transcript].filter(Boolean).join("\n").trim();
    wake = nexWakeWord(message);
    const audioContinuation = Boolean(pending) && (
      isConfirmation(message)
      || isCancellation(message)
      || Boolean(clarification)
    );
    if (!audioContinuation && !wake.activated) {
      await entities.EventoSistema.update(sourceEvent.id, {
        status_processamento: "ignorado",
        processado_pelo_agente: false,
        erro_processamento: "Nex não foi acionado no início do áudio.",
      });
      return { id: sourceEvent.id, status: "wake_word_missing" };
    }
    if (wake.activated) message = wake.command;
  } else {
    const textContinuation = snapshot?.has_media !== true && Boolean(pending) && (
      isConfirmation(message)
      || isCancellation(message)
      || Boolean(clarification)
    );
    if (!textContinuation && !wake.activated) {
      await entities.EventoSistema.update(sourceEvent.id, {
        status_processamento: "ignorado",
        processado_pelo_agente: false,
        erro_processamento: "Nex não foi acionado no início da mensagem.",
      });
      return { id: sourceEvent.id, status: "wake_word_missing" };
    }
    if (wake.activated) message = wake.command;
  }

  if (!message && snapshot?.has_media !== true) {
    await sendReply(entities, empresaId, connectionId, chatPhone, "👋 *Nex ativado.* Pode falar.", deps);
    await entities.EventoSistema.update(sourceEvent.id, {
      status_processamento: "processado",
      processado_pelo_agente: true,
      erro_processamento: "",
    });
    return { id: sourceEvent.id, status: "wake_word_only" };
  }

  if (snapshot?.has_media !== true && isNexIntroductionIntent(message)) {
    await sendReply(entities, empresaId, connectionId, chatPhone, nexIntroduction(profile), deps);
    await entities.EventoSistema.update(sourceEvent.id, {
      status_processamento: "processado",
      processado_pelo_agente: true,
      erro_processamento: "",
    });
    return { id: sourceEvent.id, status: "introduction" };
  }

  // Só depois de "Nex" (ou de uma continuação pendente) mostramos atividade e tocamos no MCP/IA.
  void sendTyping(entities, empresaId, connectionId, chatPhone, deps, 6500);

  const health = await invokeMCP({ operation: "health" }, profile, entities, deps, now);
  if (!health.ok) {
    await sendReply(entities, empresaId, connectionId, chatPhone, waText(health.data?.error, 1000) || "Seu perfil não possui acesso ao MCP do Next OS.", deps);
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: "denied" };
  }

  if (snapshot?.has_media === true && !kind) {
    await sendReply(entities, empresaId, connectionId, chatPhone, "Recebi o arquivo, mas por enquanto consigo operar pelo Nex apenas com áudio, imagem e PDF.", deps);
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: "unsupported_media" };
  }

  if (kind) {
    void sendTyping(entities, empresaId, connectionId, chatPhone, deps, 6500);
    if (!downloaded) downloaded = await downloadWhatsAppMedia(entities, empresaId, connectionId, snapshot, deps);
    if (kind === "audio") {
      // O áudio já foi transcrito acima; daqui em diante segue exatamente o fluxo de texto.
    } else {
      if (kind === "document" && downloaded.mimetype !== "application/pdf") {
        await sendReply(entities, empresaId, connectionId, chatPhone, "Por enquanto, documentos financeiros precisam ser enviados em PDF. Imagens de comprovantes também são aceitas.", deps);
        await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
        return { id: sourceEvent.id, status: "unsupported_document" };
      }

      const existingPending = await pendingCommand(entities, empresaId, profileId, chatPhone, now);
      if (existingPending?.id) {
        await entities.WhatsAppPendingCommand.update(existingPending.id, { status: "cancelled" }).catch(() => undefined);
      }
      const analyzed = await persistAndExtractFinancialDocument(downloaded.file, deps);
      const settlement = await settlementActionFromDocument(
        snapshot,
        analyzed.fileUri,
        analyzed.extracted,
        profile,
        entities,
        deps,
        now,
      );

      if (settlement.status === "needs_direction") {
        const question = "Li este comprovante, mas não consegui determinar com segurança se ele representa dinheiro recebido de um cliente ou um pagamento feito a um fornecedor. Responda, por exemplo: “é recebimento da Top Fit” ou “é pagamento de fornecedor”.";
        await createFinancialClarificationPending(entities, {
          empresaId,
          profileId,
          userId: waText(profile.user_id, 180),
          connectionId,
          chatPhone,
          sourceEventId: waText(sourceEvent.id, 120),
          commandId: waText(sourceEvent?.correlation_id || sourceEvent?.id || crypto.randomUUID(), 100),
          prompt: message || "Comprovante financeiro enviado pelo WhatsApp.",
          question,
          context: {
            file_uri: analyzed.fileUri,
            extracted: compactFinancialExtracted(analyzed.extracted),
            direction: "",
            counterparty: financialCounterparty(snapshot, analyzed.extracted),
            candidates: [],
          },
        }, now);
        await sendReply(
          entities,
          empresaId,
          connectionId,
          chatPhone,
          question,
          deps,
        );
        await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
        return { id: sourceEvent.id, status: "document_needs_direction" };
      }

      if (settlement.status === "ambiguous") {
        const options = clarificationOptions(settlement.candidates || []);
        const question = [
          `Encontrei mais de uma conta aberta que pode receber essa baixa de ${money(analyzed.extracted?.amount)}.`,
          ...options,
          "",
          "Responda com o número da opção ou com o vencimento. Não lancei nada ainda.",
        ].join("\n");
        await createFinancialClarificationPending(entities, {
          empresaId,
          profileId,
          userId: waText(profile.user_id, 180),
          connectionId,
          chatPhone,
          sourceEventId: waText(sourceEvent.id, 120),
          commandId: waText(sourceEvent?.correlation_id || sourceEvent?.id || crypto.randomUUID(), 100),
          prompt: message || "Comprovante financeiro enviado pelo WhatsApp.",
          question,
          context: {
            file_uri: analyzed.fileUri,
            extracted: compactFinancialExtracted(analyzed.extracted),
            direction: settlement.direction,
            counterparty: waText(settlement.counterparty, 180),
            candidates: compactFinancialCandidates(settlement.candidates || []),
          },
        }, now);
        await sendReply(
          entities,
          empresaId,
          connectionId,
          chatPhone,
          question,
          deps,
        );
        await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
        return { id: sourceEvent.id, status: "document_ambiguous" };
      }

      if (settlement.status === "not_found") {
        const directionLabel = settlement.direction === "receber" ? "conta a receber" : "conta a pagar";
        const counterpart = waText(settlement.counterparty, 180);
        const question = `Li o comprovante como ${settlement.direction === "receber" ? "recebimento" : "pagamento"} de ${money(analyzed.extracted?.amount)}, mas não encontrei uma ${directionLabel} aberta${counterpart ? ` para ${counterpart}` : ""}. Informe o nome do cliente/fornecedor ou o vencimento da conta. Não lancei nada ainda.`;
        await createFinancialClarificationPending(entities, {
          empresaId,
          profileId,
          userId: waText(profile.user_id, 180),
          connectionId,
          chatPhone,
          sourceEventId: waText(sourceEvent.id, 120),
          commandId: waText(sourceEvent?.correlation_id || sourceEvent?.id || crypto.randomUUID(), 100),
          prompt: message || "Comprovante financeiro enviado pelo WhatsApp.",
          question,
          context: {
            file_uri: analyzed.fileUri,
            extracted: compactFinancialExtracted(analyzed.extracted),
            direction: settlement.direction,
            counterparty: "",
            candidates: [],
          },
        }, now);
        await sendReply(
          entities,
          empresaId,
          connectionId,
          chatPhone,
          question,
          deps,
        );
        await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
        return { id: sourceEvent.id, status: "document_not_found" };
      }

      if (settlement.status === "lookup_failed") {
        await sendReply(
          entities,
          empresaId,
          connectionId,
          chatPhone,
          settlement.error || "Li o comprovante, mas não consegui consultar as contas abertas agora. Nenhum lançamento foi feito.",
          deps,
        );
        await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
        return { id: sourceEvent.id, status: "document_lookup_failed" };
      }

      let action: any = settlement.status === "ready" ? settlement.action : null;
      if (!action && settlement.status === "not_settlement") {
        action = financialActionFromDocument(snapshot, analyzed.fileUri, analyzed.extracted, now);
      }
      if (!action) {
        await sendReply(
          entities,
          empresaId,
          connectionId,
          chatPhone,
          "Recebi e li o documento, mas não consegui identificar com segurança o valor e os dados necessários para um lançamento financeiro. Envie uma foto/PDF mais nítido ou complemente por texto/áudio. Nenhum lançamento foi feito.",
          deps,
        );
        await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
        return { id: sourceEvent.id, status: "document_incomplete" };
      }

      const commandId = waText(sourceEvent?.correlation_id || sourceEvent?.id || crypto.randomUUID(), 100);
      await entities.WhatsAppPendingCommand.create({
        empresa_id: empresaId,
        usuario_acesso_id: profileId,
        user_id: waText(profile.user_id, 180),
        connection_id: connectionId,
        chat_phone: chatPhone,
        source_event_id: waText(sourceEvent.id, 120),
        command_id: commandId,
        actions_json: JSON.stringify([action]),
        prompt: message || "Documento financeiro enviado pelo WhatsApp.",
        confirm_message: action.confirmMessage,
        status: "pending_confirmation",
        created_at: now.toISOString(),
        expires_at: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
        executed_at: "",
        last_error: "",
      });
      await sendReply(
        entities,
        empresaId,
        connectionId,
        chatPhone,
        [
          "Documento financeiro analisado.",
          action.confirmMessage,
          "",
          "Para executar, responda exatamente: CONFIRMAR",
          "Para desistir: CANCELAR",
        ].join("\n"),
        deps,
      );
      await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
      return { id: sourceEvent.id, status: "document_awaiting_confirmation" };
    }
  }

  if (!message) {
    await entities.EventoSistema.update(sourceEvent.id, {
      status_processamento: "ignorado",
      processado_pelo_agente: false,
      erro_processamento: "Mensagem sem texto ou mídia compatível.",
    });
    return { id: sourceEvent.id, status: "ignored" };
  }

  if (pending && clarification) {
    if (isCancellation(message)) {
      await entities.WhatsAppPendingCommand.update(pending.id, { status: "cancelled" });
      await sendReply(entities, empresaId, connectionId || waText(pending.connection_id, 120), chatPhone, "Comprovante cancelado. Nenhuma baixa ou lançamento foi executado.", deps);
      await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
      return { id: sourceEvent.id, status: "clarification_cancelled" };
    }
    if (isConfirmation(message)) {
      await sendReply(
        entities,
        empresaId,
        connectionId || waText(pending.connection_id, 120),
        chatPhone,
        `Ainda não há uma baixa pronta para confirmar. ${waText(pending.confirm_message, 1200) || "Responda à pergunta anterior primeiro."}`,
        deps,
      );
      await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
      return { id: sourceEvent.id, status: "clarification_still_needed" };
    }

    const resolved = await resolveFinancialClarification(message, clarification, profile, entities, deps, now);
    if (resolved.status === "ready") {
      await entities.WhatsAppPendingCommand.update(pending.id, {
        actions_json: JSON.stringify([resolved.action]),
        prompt: `${waText(pending.prompt, 7000)}\nEsclarecimento: ${message}`.slice(0, 8000),
        confirm_message: resolved.action.confirmMessage,
        expires_at: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
        last_error: "",
      });
      await sendReply(
        entities,
        empresaId,
        connectionId || waText(pending.connection_id, 120),
        chatPhone,
        [
          "Entendi a qual conta o comprovante pertence.",
          resolved.action.confirmMessage,
          "",
          "Para executar, responda exatamente: CONFIRMAR",
          "Para desistir: CANCELAR",
        ].join("\n"),
        deps,
      );
      await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
      return { id: sourceEvent.id, status: "clarification_resolved" };
    }

    if (resolved.status === "invalid") {
      await entities.WhatsAppPendingCommand.update(pending.id, { status: "error", last_error: waText(resolved.question, 900) });
    } else if (resolved.status !== "lookup_failed") {
      await entities.WhatsAppPendingCommand.update(pending.id, {
        actions_json: JSON.stringify([{ kind: "financial_clarification", ...(resolved.context || clarification) }]),
        prompt: `${waText(pending.prompt, 7000)}\nEsclarecimento: ${message}`.slice(0, 8000),
        confirm_message: resolved.question,
        expires_at: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
        last_error: "",
      });
    }
    await sendReply(
      entities,
      empresaId,
      connectionId || waText(pending.connection_id, 120),
      chatPhone,
      resolved.question,
      deps,
    );
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: `clarification_${resolved.status}` };
  }

  if (pending && isConfirmation(message)) {
    await entities.WhatsAppPendingCommand.update(pending.id, { status: "executing" });
    try {
      const resultMessage = await executeConfirmedActions(pending, profile, entities, deps, now);
      await entities.WhatsAppPendingCommand.update(pending.id, { status: "executed", executed_at: now.toISOString(), last_error: "" });
      await sendReply(entities, empresaId, connectionId || waText(pending.connection_id, 120), chatPhone, `Comando confirmado.\n${resultMessage}`, deps);
      await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
      return { id: sourceEvent.id, status: "confirmed" };
    } catch (error) {
      const messageSafe = waText((error as Error)?.message, 500) || "Falha ao executar a confirmação.";
      await entities.WhatsAppPendingCommand.update(pending.id, { status: "error", last_error: messageSafe });
      throw error;
    }
  }
  if (pending && isCancellation(message)) {
    await entities.WhatsAppPendingCommand.update(pending.id, { status: "cancelled" });
    await sendReply(entities, empresaId, connectionId || waText(pending.connection_id, 120), chatPhone, "Comando cancelado. Nenhuma alteração foi executada.", deps);
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: "cancelled" };
  }
  if (pending) {
    await entities.WhatsAppPendingCommand.update(pending.id, { status: "cancelled" }).catch(() => undefined);
  }

  const directRead = readIntent(message, now);
  if (directRead) {
    const result = await invokeMCP(directRead, profile, entities, deps, now);
    const reply = result.ok ? formatMCPRead(String(directRead.operation), result.data) : (waText(result.data?.error, 1000) || "Não foi possível concluir a consulta.");
    await sendReply(entities, empresaId, connectionId, chatPhone, reply, deps);
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: result.ok ? "read" : "read_error" };
  }

  // Reforça a presença antes do trecho potencialmente mais demorado da IA.
  void sendTyping(entities, empresaId, connectionId, chatPhone, deps, 6500);
  const agent = await runCentralAgent(message, sourceEvent, profile, entities, deps, now);
  if (!agent.ok) {
    const fallback = waText(agent.data?.error, 1200) || "Não consegui interpretar esse comando agora.";
    await sendReply(entities, empresaId, connectionId, chatPhone, fallback, deps);
    await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
    return { id: sourceEvent.id, status: "ai_denied" };
  }

  const content = waText(agent.data?.content, 2400);
  const rawActions = Array.isArray(agent.data?.actions) ? agent.data.actions : [];
  const actions = rawActions
    .map(normalizeAction)
    .filter((action) =>
      ["create", "update", "archive", "settle", "repeat"].includes(action.operation)
      && action.entity
      && (action.entity !== "NexInstrucao" || String(profile?.papel || "") === "admin"));
  if (actions.length) {
    const commandId = waText(sourceEvent?.correlation_id || sourceEvent?.id || crypto.randomUUID(), 100);
    const modelConfirmMessage = rawActions.map((action: any) => waText(action?.confirm_message, 500)).filter(Boolean).join("\n");
    const learningConfirmMessage = actions
      .filter((action) => action.entity === "NexInstrucao")
      .map(nexInstructionConfirmMessage)
      .join("\n");
    const confirmMessage = modelConfirmMessage
      || learningConfirmMessage
      || `Confirma executar ${actions.length} alteração(ões) no Next OS?`;
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    await entities.WhatsAppPendingCommand.create({
      empresa_id: empresaId,
      usuario_acesso_id: profileId,
      user_id: waText(profile.user_id, 180),
      connection_id: connectionId,
      chat_phone: chatPhone,
      source_event_id: waText(sourceEvent.id, 120),
      command_id: commandId,
      actions_json: JSON.stringify(actions),
      prompt: message,
      confirm_message: confirmMessage,
      status: "pending_confirmation",
      created_at: now.toISOString(),
      expires_at: expiresAt,
      executed_at: "",
      last_error: "",
    });
    const reply = [content, confirmMessage].filter(Boolean).join("\n\n");
    await sendConfirmationPrompt(entities, empresaId, connectionId, chatPhone, reply, deps);
  } else {
    await sendReply(entities, empresaId, connectionId, chatPhone, content || "Consulta concluída.", deps);
  }

  await entities.EventoSistema.update(sourceEvent.id, { status_processamento: "processado", processado_pelo_agente: true, erro_processamento: "" });
  return { id: sourceEvent.id, status: actions.length ? "awaiting_confirmation" : "answered" };
}

export async function handleRequest(request: Request, deps: AgentDependencies = {}) {
  const base44 = (deps.createClient || createClientFromRequest)(request);
  try {
    const body = await request.json().catch(() => ({})) as Record<string, any>;
    const entityHook = body?.event?.entity_name === "EventoSistema"
      && ["create", "update"].includes(waText(body?.event?.type, 30));
    const mode = waText(body?.mode, 80) || (entityHook ? "event_whatsapp_agent" : "");
    if (!["scheduled_whatsapp_agent", "event_whatsapp_agent", "manual_whatsapp_agent"].includes(mode)) {
      return Response.json({ error: "Invalid processing mode.", code: "INVALID_MODE" }, { status: 400 });
    }

    // Automacoes Base44 rodam autenticadas como o usuario que criou a automacao.
    // Mantemos a exigencia de admin inclusive nos gatilhos internos.
    const user = await base44.auth.me().catch(() => null);
    if (!user || String(user.role || "").toLowerCase() !== "admin") {
      return Response.json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" }, { status: 403 });
    }

    // O hook observa EventoSistema inteiro; so acorda o worker quando o registro
    // criado e uma mensagem WhatsApp realmente pendente. Outros eventos saem cedo.
    if (entityHook && body?.payload_too_large !== true) {
      const hookData = body?.data && typeof body.data === "object" ? body.data : null;
      if (!hookData || hookData?.entidade !== "WhatsAppWebhook" || hookData?.status_processamento !== "pendente") {
        return Response.json({ ok: true, ignored: true, reason: "not_pending_whatsapp_event" });
      }
    }

    const entities = base44.asServiceRole.entities;
    const now = deps.now?.() || new Date();
    const runtimeDeps: AgentDependencies = {
      ...deps,
      uploadPrivateFile: deps.uploadPrivateFile || ((file: File) => base44.integrations.Core.UploadPrivateFile({ file })),
      createSignedFileUrl: deps.createSignedFileUrl || ((fileUri: string, expiresIn: number) => base44.integrations.Core.CreateFileSignedUrl({ file_uri: fileUri, expires_in: expiresIn })),
      extractUploadedFile: deps.extractUploadedFile || ((fileUrl: string, schema: Record<string, unknown>) => base44.integrations.Core.ExtractDataFromUploadedFile({ file_url: fileUrl, json_schema: schema })),
      transcribeAudio: deps.transcribeAudio || (async (file: File, profile: any) => {
        const invoked = await base44.asServiceRole.functions.invoke("transcribeAudio", {
          audio: file,
          internal_profile_id: waText(profile?.id, 160),
          internal_empresa_id: waText(profile?.empresa_id, 160),
        });
        const payload = invoked?.data && typeof invoked.data === "object" ? invoked.data : invoked;
        if (payload?.error) throw new WhatsAppAgentError(Number(payload?.status || 502), waText(payload.error, 500), waText(payload?.code, 120) || "WHATSAPP_AUDIO_TRANSCRIPTION_FAILED");
        const transcript = waText(payload?.text, 8000);
        if (!transcript) throw new WhatsAppAgentError(422, "O áudio não possui fala compreensível.", "WHATSAPP_AUDIO_EMPTY");
        return transcript;
      }),
    };
    const requestedEventId = mode === "event_whatsapp_agent" ? waText(body?.event_id, 120) : "";
    let pending: any[] = [];
    if (requestedEventId) {
      const requested = await entities.EventoSistema.get(requestedEventId).catch(() => null);
      if (requested?.entidade === "WhatsAppWebhook" && requested?.status_processamento === "pendente") {
        pending = [requested];
      }
    } else {
      pending = await entities.EventoSistema.filter({
        entidade: "WhatsAppWebhook",
        status_processamento: "pendente",
      }, "data_evento", 30).catch(() => []);
    }

    const results: any[] = [];
    for (const item of Array.isArray(pending) ? pending : []) {
      const current = await entities.EventoSistema.get(item.id).catch(() => item);
      if (!current || current.status_processamento !== "pendente") continue;
      await entities.EventoSistema.update(current.id, { status_processamento: "processando", erro_processamento: "" });
      try {
        results.push(await processOne(entities, { ...current, status_processamento: "processando" }, runtimeDeps, now));
      } catch (error) {
        const message = waText((error as Error)?.message, 700) || "Falha no agente WhatsApp.";
        await entities.EventoSistema.update(current.id, {
          status_processamento: "erro",
          processado_pelo_agente: false,
          erro_processamento: message,
        }).catch(() => undefined);
        results.push({ id: current.id, status: "error" });
      }
    }
    return Response.json({ ok: true, processed: results.length, results });
  } catch (caught) {
    const error = caught instanceof WhatsAppAgentError
      ? caught
      : new WhatsAppAgentError(500, "Não foi possível processar o agente do WhatsApp.", "WHATSAPP_AGENT_FAILED");
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  } finally {
    base44.cleanup?.();
  }
}
