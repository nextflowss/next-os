import { previewPdfHtml } from "@/services/pdf/pdfDownload";
import { ACTIVE_CONTRACT_TEMPLATE_VERSION } from "../../../../base44/shared/contract-template-registry";

export const CONTRACT_TEMPLATE_VERSION = ACTIVE_CONTRACT_TEMPLATE_VERSION;

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(value || ""))) return escapeHtml(value || "");
  const [year, month, day] = String(value).slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function formatCurrency(value) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function labelPaymentMethod(value) {
  const labels = { pix: "PIX", boleto: "boleto", cartao: "cartão", dinheiro: "dinheiro", transferencia: "transferência bancária", outro: "outro meio cadastrado" };
  return labels[value] || value;
}

function address(party) {
  const line = [party.endereco, party.numero, party.complemento, party.bairro].filter(Boolean).join(", ");
  const city = [party.cidade, party.uf].filter(Boolean).join("/");
  return [line, city, party.cep ? `CEP ${party.cep}` : ""].filter(Boolean).join(" — ");
}

function partyDescription(party, contractor = false) {
  const displayName = party.razao_social || party.nome_legal;
  const fantasy = party.nome_fantasia ? `, nome fantasia ${party.nome_fantasia}` : "";
  const representative = party.representante_nome || party.representante_legal_nome;
  return `<strong>${escapeHtml(displayName)}</strong>${escapeHtml(fantasy)}, inscrita(o) no CPF/CNPJ sob nº <strong>${escapeHtml(party.cpf_cnpj)}</strong>, com endereço em ${escapeHtml(address(party))}${representative ? `, neste ato representada(o) por <strong>${escapeHtml(representative)}</strong>` : ""}, doravante denominada(o) ${contractor ? "CONTRATADA" : "CONTRATANTE"}.`;
}

function portfolioClause(options) {
  if (options.autorizacao_uso_portfolio === "autorizado") {
    return "A CONTRATANTE autoriza expressamente a CONTRATADA a exibir, em portfólio institucional e apresentações comerciais, entregáveis finais produzidos no âmbito deste contrato, respeitados confidencialidade, dados pessoais e materiais de terceiros.";
  }
  if (options.autorizacao_uso_portfolio === "nao_autorizado") {
    return "A CONTRATANTE não autoriza o uso dos materiais e resultados deste contrato no portfólio da CONTRATADA, salvo autorização posterior, específica e registrada por escrito.";
  }
  return options.texto_personalizado_uso_portfolio;
}

function intellectualPropertyClause(options) {
  const common = "Materiais, marcas, dados e conteúdos fornecidos pela CONTRATANTE permanecem sob sua responsabilidade e titularidade. Ferramentas, métodos, bibliotecas, templates, componentes e código preexistentes da CONTRATADA não se transferem por este contrato. Licenças de terceiros permanecem sujeitas aos respectivos termos, e arquivos-fonte/editáveis somente integram a entrega quando estiverem expressamente incluídos no escopo.";
  if (options.regra_propriedade_intelectual === "cessao_apos_pagamento") {
    return `${common} Após a quitação integral, os direitos patrimoniais sobre os materiais criados especificamente e identificados como entregáveis finais são cedidos à CONTRATANTE, nos limites do escopo e sem abranger os elementos preexistentes ou de terceiros.`;
  }
  if (options.regra_propriedade_intelectual === "licenca_uso") {
    return `${common} Após a quitação, a CONTRATADA concede à CONTRATANTE licença de uso dos entregáveis finais para as finalidades previstas no escopo, sem cessão automática de elementos preexistentes, fontes ou licenças de terceiros.`;
  }
  return `${common} ${options.texto_personalizado_propriedade_intelectual}`;
}

function renewalText(term) {
  if (term.regra_renovacao === "automatica") return "Ao fim do prazo, haverá renovação automática conforme a regra expressamente cadastrada, admitida manifestação contrária por escrito nos termos acordados entre as partes.";
  if (term.regra_renovacao === "mediante_novo_acordo") return "A continuidade após a vigência dependerá de novo acordo expresso entre as partes.";
  return "Não há renovação automática; eventual continuidade dependerá de novo instrumento ou aditivo expresso.";
}

function terminationText(scope = {}) {
  const type = String(scope.tipo_contrato || "");
  if (["recorrencia", "assinatura", "projeto"].includes(type)) {
    return "Em caso de rescisão unilateral antecipada por iniciativa da CONTRATANTE, será devida multa correspondente a 30% do valor proporcional que restaria do contrato entre a data da solicitação de rescisão e o fim da vigência. O saldo-base será calculado proporcionalmente aos dias restantes. Valores vencidos e obrigações anteriores à solicitação permanecem devidos.";
  }
  return "Para serviços One-Demand não há multa rescisória automática neste instrumento. Permanecem devidos os valores relativos a serviços já executados, etapas concluídas e custos previamente assumidos conforme o escopo contratado.";
}

function renderScopeRows(scope) {
  const deliverables = Array.isArray(scope.deliverables) ? scope.deliverables : [];
  if (!deliverables.length) {
    return `<tr><td>${escapeHtml(scope.servico_principal)}</td><td>${escapeHtml(scope.entrega_padrao || scope.objeto || scope.escopo_personalizado)}</td><td>Conforme escopo cadastrado</td></tr>`;
  }
  return deliverables.map((item) => {
    const quantity = item.quantity ? `${item.quantity} ${item.unit || ""}`.trim() : "Conforme descrição cadastrada";
    return `<tr><td>${escapeHtml(scope.servico_principal)}</td><td>${escapeHtml(item.description)}</td><td>${escapeHtml(quantity)}</td></tr>`;
  }).join("");
}

function pageSafeContractContent(content = "") {
  return String(content)
    .replace(/<p>/g, '<p data-pdf-block>')
    .replace(/<div class="intro">/g, '<div class="intro" data-pdf-block>')
    .replace(/<div class="note">/g, '<div class="note" data-pdf-block>');
}

function section(number, title, content, attributes = "") {
  const pageSafeContent = pageSafeContractContent(content);
  return `<section class="clause" ${attributes}><h2 data-pdf-block data-pdf-keep-with-next data-pdf-keep-with-next-lines="3">${number}. ${escapeHtml(title)}</h2>${pageSafeContent}</section>`;
}

function contractorLogo(contractor = {}) {
  const custom = String(contractor.logo_url || contractor.logo_asset_snapshot?.url || "").trim();
  if (custom) return `<img class="brand" src="${escapeHtml(custom)}" alt="${escapeHtml(contractor.nome_fantasia || contractor.razao_social || "Empresa")}" />`;
  if (contractor.logo_asset_snapshot?.strategy === "wordmark_v1") return `<img class="brand" src="/next-logo-black.webp" alt="Next" />`;
  return `<div style="font-size:18px;font-weight:900;max-width:300px">${escapeHtml(contractor.nome_fantasia || contractor.razao_social || "")}</div>`;
}

const CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; color: #1d1a22; font-family: Arial, Helvetica, sans-serif; font-size: 12.2px; line-height: 1.58; }
  .brand-line { height: 6px; background: linear-gradient(90deg,#ff00c8,#7a2cff 52%,#00e5e5); }
  .header { padding: 18px 20px 15px; border-bottom: 1px solid #e7e2ea; background: linear-gradient(135deg,#fff,#fbf7ff); }
  .header-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; }
  .brand { height: 30px; width: auto; object-fit: contain; }
  .meta { text-align: right; color: #6a6470; font-size: 9.5px; }
  .header h1 { margin: 16px 0 4px; font-size: 24px; line-height: 1.15; letter-spacing: -.5px; }
  .header .number { color: #7a2cff; font-size: 11.5px; font-weight: 800; letter-spacing: 1.1px; text-transform: uppercase; }
  .content { padding: 15px 20px 24px; }
  .intro { margin-bottom: 14px; padding: 12px 14px; border: 1px solid #e7e2ea; border-radius: 12px; background: #fcfaff; }
  .clause { margin: 0 0 12px; }
  h2 { margin: 0 0 7px; padding-left: 10px; border-left: 3px solid #ff00c8; color: #211b28; font-size: 13.5px; line-height: 1.3; text-transform: uppercase; }
  p { margin: 5px 0; text-align: justify; }
  ul { margin: 7px 0 8px 18px; padding: 0; }
  li { margin: 3px 0; }
  table { width: 100%; margin: 10px 0 8px; border-collapse: separate; border-spacing: 0; table-layout: fixed; border: 1px solid #e3dce8; border-radius: 10px; overflow: hidden; }
  thead { background: #f2e8ff; }
  th { padding: 8px; color: #30223b; font-size: 9.5px; text-align: left; text-transform: uppercase; letter-spacing: .45px; }
  td { padding: 8px; border-top: 1px solid #eee8f2; vertical-align: top; overflow-wrap: anywhere; }
  .note { margin-top: 8px; padding: 9px 11px; border-radius: 8px; background: #f6f4f8; color: #4f4955; font-size: 10.5px; }
  .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; margin-top: 28px; padding-top: 8px; }
  .signature { padding-top: 34px; border-top: 1px solid #242027; text-align: center; font-size: 10.5px; }
  .signature strong { display: block; font-size: 11px; }
  .signature span { display: block; }
  .acceptance-certificate { margin-top: 24px; padding: 16px; border: 1px solid #c9eadb; border-radius: 12px; background: #f5fffa; }
  .acceptance-certificate h2 { border-left-color: #10b981; color: #173d31; }
  .acceptance-certificate p { text-align: left; }
  .acceptance-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 18px; margin-top: 10px; }
  .acceptance-item { min-width: 0; font-size: 10.5px; color: #4f5d58; }
  .acceptance-item strong { display: block; margin-bottom: 2px; color: #18342b; font-size: 9px; text-transform: uppercase; letter-spacing: .35px; }
  .acceptance-hash { margin-top: 8px; overflow-wrap: anywhere; font-family: monospace; font-size: 8px; color: #5f6f69; }
  .template-meta { margin-top: 28px; color: #77717d; font-size: 8.5px; text-align: center; }
`;

function renderConsolidatedContractV1(snapshot) {
  const contractor = snapshot.contratada_snapshot || {};
  const client = snapshot.contratante_snapshot || {};
  const options = snapshot.clauses_options_snapshot || {};
  const items = Array.isArray(snapshot.contratos_snapshot) ? snapshot.contratos_snapshot : [];
  const logo = contractorLogo(contractor);
  const title = snapshot.nome_contrato || "Contrato consolidado de prestação de serviços";

  const servicesHtml = items.map((item, index) => {
    const scope = item.scope_snapshot || {};
    return `<div class="intro" data-pdf-block><p><strong>${index + 1}. ${escapeHtml(item.nome_contrato || scope.servico_principal || "Serviço")}</strong>${item.numero_contrato ? ` — referência ${escapeHtml(item.numero_contrato)}` : ""}</p><p>${escapeHtml(scope.objeto || scope.entrega_padrao || scope.escopo_personalizado || "Escopo conforme cadastro.")}</p><table data-pdf-block data-pdf-split><thead><tr><th>Serviço</th><th>Entregável</th><th>Quantidade/regra</th></tr></thead><tbody>${renderScopeRows(scope)}</tbody></table>${Array.isArray(scope.nao_inclui) && scope.nao_inclui.length ? `<p><strong>Não incluído:</strong></p><ul data-pdf-block data-pdf-split>${scope.nao_inclui.map((entry) => `<li>${escapeHtml(entry)}</li>`).join("")}</ul>` : ""}${scope.escopo_personalizado ? `<div class="note"><strong>Escopo customizado:</strong> ${escapeHtml(scope.escopo_personalizado)}</div>` : ""}</div>`;
  }).join("");

  const termsRows = items.map((item) => {
    const term = item.term_snapshot || {};
    const endText = term.data_fim ? formatDate(term.data_fim) : "Sem data final cadastrada";
    const duration = term.duracao_minima_meses ? `${term.duracao_minima_meses} mês(es)` : "Conforme datas cadastradas";
    return `<tr><td>${escapeHtml(item.nome_contrato)}</td><td>${formatDate(term.data_inicio)}</td><td>${endText}</td><td>${escapeHtml(duration)}</td></tr>`;
  }).join("");

  const financialRows = items.map((item) => {
    const financial = item.financial_snapshot || {};
    return `<tr><td>${escapeHtml(item.nome_contrato)}</td><td>${financial.tipo_valor === "mensal" ? "Mensal" : "Total"}</td><td><strong>${formatCurrency(financial.valor)}</strong></td><td>${escapeHtml(financial.condicoes_pagamento || "Conforme cadastro")}</td></tr>`;
  }).join("");

  const clauses = [
    section(1, "Identificação das partes", `<div class="intro"><p>${partyDescription(contractor, true)}</p><p>${partyDescription(client, false)}</p></div>`),
    section(2, "Serviços que compõem esta contratação", `<p>Este instrumento consolida <strong>${items.length}</strong> contratos operacionais da mesma CONTRATANTE. Cada serviço permanece independente no controle operacional, financeiro e de entregáveis da CONTRATADA, mas integra este único instrumento jurídico.</p>${servicesHtml}`),
    section(3, "Prazo e vigência por serviço", `<table data-pdf-block data-pdf-split><thead><tr><th>Serviço</th><th>Início</th><th>Fim</th><th>Prazo mínimo</th></tr></thead><tbody>${termsRows}</tbody></table><p>O encerramento ou alteração de um serviço não extingue automaticamente os demais, salvo acordo expresso entre as partes.</p>`),
    section(4, "Valores e condições de pagamento", `<table data-pdf-block data-pdf-split><thead><tr><th>Serviço</th><th>Natureza</th><th>Valor contratado</th><th>Condição</th></tr></thead><tbody>${financialRows}</tbody></table><p>Cada cobrança seguirá exclusivamente a condição financeira cadastrada para o respectivo serviço. Valores mensais e valores de implantação não se confundem.</p>`),
    section(5, "Obrigações da contratada", `<p>Executar cada serviço com diligência profissional, conforme seus respectivos escopos, prazos e condições cadastradas; comunicar impedimentos relevantes; e disponibilizar os entregáveis previstos.</p>`),
    section(6, "Obrigações do contratante", "<p>Fornecer informações, acessos, materiais e aprovações necessários; assegurar direitos sobre os conteúdos fornecidos; e pagar cada serviço conforme sua condição financeira específica.</p>"),
    section(7, "Alterações de escopo e serviços", "<p>Alterações de escopo, preço, prazo, início de recorrência ou condição essencial de qualquer serviço deverão ser registradas expressamente. A inclusão ou exclusão de um serviço poderá ser formalizada por aditivo sem necessidade de substituir os controles operacionais dos demais contratos.</p>"),
    section(8, "Propriedade intelectual", `<p>${escapeHtml(intellectualPropertyClause(options))}</p>`),
    section(9, "Autorização de uso de imagem e portfólio", `<p>${escapeHtml(portfolioClause(options))}</p>`),
    section(10, "Confidencialidade", "<p>As partes tratarão como confidenciais as informações não públicas recebidas em razão desta contratação e limitarão seu uso à execução dos serviços.</p>"),
    section(11, "Proteção de dados pessoais — LGPD", "<p>As partes tratarão dados pessoais apenas para finalidades relacionadas à execução dos serviços, em extensão necessária e com acesso limitado, observando as responsabilidades efetivamente assumidas em cada operação.</p>"),
    section(12, "Rescisão e cancelamento", `<p>A rescisão poderá atingir um ou mais serviços, conforme comunicação e condições aplicáveis a cada contrato operacional. O cancelamento de um serviço não cancela automaticamente os demais.</p>${items.map((item) => `<p><strong>${escapeHtml(item.nome_contrato || item.scope_snapshot?.servico_principal || "Serviço")}:</strong> ${escapeHtml(terminationText(item.scope_snapshot || {}))}</p>`).join("")}`),
    section(13, "Disposições gerais", "<p>A consolidação documental não elimina a autonomia operacional e financeira dos contratos que a compõem. Em caso de divergência específica de escopo, preço ou vigência, prevalecerão os dados expressamente identificados para o serviço correspondente neste instrumento.</p>"),
    section(14, "Foro", `<p>Fica eleito o foro de <strong>${escapeHtml(options.foro)}</strong>, ressalvadas competências legais inderrogáveis.</p>`),
    section(15, "Assinaturas", `<p>As partes declaram que leram e compreenderam este instrumento consolidado.</p><div class="signatures" data-pdf-block data-pdf-prefer-page data-pdf-keep-with-previous><div class="signature"><strong>${escapeHtml(contractor.razao_social)}</strong>${contractor.representante_nome ? `<span>${escapeHtml(contractor.representante_nome)}</span>` : ""}<span>CONTRATADA</span></div><div class="signature"><strong>${escapeHtml(client.nome_legal)}</strong>${client.representante_legal_nome ? `<span>${escapeHtml(client.representante_legal_nome)}</span>` : ""}<span>CONTRATANTE</span></div></div>`, "data-pdf-prefer-page"),
  ].join("");

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title><style>${CSS}</style></head><body data-pdf-layout="compact"><div class="brand-line"></div><header class="header" data-pdf-block><div class="header-top">${logo}<div class="meta">Emitido em ${escapeHtml(formatDateTime(snapshot.generated_at))}<br/>Template ${escapeHtml(snapshot.template_version)}<br/>Versão ${escapeHtml(snapshot.document_version)}</div></div><div class="number">Contrato consolidado nº ${escapeHtml(snapshot.numero_contrato)}</div><h1>${escapeHtml(title)}</h1></header><main class="content">${clauses}<div class="template-meta">Documento consolidado reproduzível pelo snapshot ${escapeHtml(snapshot.document_hash || "prévia sem hash persistido")}.</div></main></body></html>`;
}

function renderNextContractV1(snapshot) {
  if (snapshot?.tipo_documento === "consolidado") return renderConsolidatedContractV1(snapshot);
  const contractor = snapshot.contratada_snapshot || {};
  const client = snapshot.contratante_snapshot || {};
  const scope = snapshot.scope_snapshot || {};
  const financial = snapshot.financial_snapshot || {};
  const term = snapshot.term_snapshot || {};
  const options = snapshot.clauses_options_snapshot || {};
  const title = snapshot.nome_contrato || "Contrato de Prestação de Serviços";
  const endText = term.data_fim ? ` até ${formatDate(term.data_fim)}` : "";
  const durationText = term.duracao_minima_meses ? `, com duração mínima cadastrada de ${term.duracao_minima_meses} mês(es)` : "";
  const revisions = options.revisoes
    ? `As revisões observarão a regra cadastrada no escopo comercial: ${escapeHtml(options.revisoes)}.`
    : "As revisões seguirão exclusivamente o escopo comercial contratado, sem quantidade presumida por este instrumento.";
  const logo = contractorLogo(contractor);

  const clauses = [
    section(1, "Identificação das partes", `<div class="intro"><p>${partyDescription(contractor, true)}</p><p>${partyDescription(client, false)}</p></div>`),
    section(2, "Objeto do contrato", `<p>A CONTRATADA prestará os serviços descritos neste instrumento e no escopo abaixo, limitados aos dados e entregáveis expressamente cadastrados para o contrato <strong>${escapeHtml(snapshot.numero_contrato)}</strong>.</p><p>${escapeHtml(scope.objeto || scope.entrega_padrao || scope.escopo_personalizado)}</p>`),
    section(3, "Escopo e entregáveis", `<table data-pdf-block data-pdf-split><thead><tr><th>Serviço</th><th>Entregável</th><th>Quantidade/regra</th></tr></thead><tbody>${renderScopeRows(scope)}</tbody></table>${scope.escopo_personalizado ? `<div class="note"><strong>Escopo customizado cadastrado:</strong> ${escapeHtml(scope.escopo_personalizado)}</div>` : ""}${Array.isArray(scope.nao_inclui) && scope.nao_inclui.length ? `<p><strong>Não incluído:</strong></p><ul data-pdf-block data-pdf-split>${scope.nao_inclui.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : ""}`),
    section(4, "Prazo e vigência", `<p>A execução terá início em <strong>${formatDate(term.data_inicio)}</strong>${endText}${durationText}. ${escapeHtml(renewalText(term))}</p>`),
    section(5, "Valor e condições de pagamento", `<p>O valor ${financial.tipo_valor === "mensal" ? "mensal" : "total"} contratado é de <strong>${formatCurrency(financial.valor)}</strong>, mediante ${escapeHtml(labelPaymentMethod(financial.forma_pagamento))}. ${escapeHtml(financial.condicoes_pagamento)}</p>${financial.numero_parcelas ? `<p>Número de parcelas cadastrado: <strong>${financial.numero_parcelas}</strong>.</p>` : ""}${financial.dia_vencimento ? `<p>Dia de vencimento cadastrado: <strong>${financial.dia_vencimento}</strong>.</p>` : ""}${Number(financial.verba_anuncio) > 0 ? `<p>Verba de anúncio cadastrada separadamente: <strong>${formatCurrency(financial.verba_anuncio)}</strong>.</p>` : ""}<p>Multas, juros ou penalidades somente serão aplicáveis quando previstos em regra ou instrumento específico aceito pelas partes; este template não cria percentual arbitrário.</p>`),
    section(6, "Obrigações da contratada", `<p>Executar os serviços com diligência profissional, conforme o escopo e os prazos cadastrados; comunicar impedimentos relevantes; limitar acessos aos dados e materiais necessários; e disponibilizar os entregáveis nos formatos previstos no escopo.</p>${options.inclui_trafego_pago ? "<p>Quando houver gestão de tráfego pago, a CONTRATADA atuará sobre as contas, acessos e orçamento disponibilizados pela CONTRATANTE, observando o escopo registrado e sem garantir resultado financeiro específico.</p>" : ""}${options.inclui_audiovisual ? "<p>Quando houver produção audiovisual, a execução dependerá de agenda, local, pessoas, autorizações e materiais disponibilizados conforme o escopo cadastrado.</p>" : ""}`),
    section(7, "Obrigações do contratante", "<p>Fornecer informações, acessos, materiais e aprovações necessários; assegurar que possui direitos sobre o conteúdo entregue à CONTRATADA; responder nos prazos operacionais acordados; e pagar os valores nas condições cadastradas.</p>"),
    section(8, "Fluxo de aprovação, revisões e prazos", `<p>${revisions}</p>${options.sla_aprovacao ? `<p>Regra de aprovação cadastrada: ${escapeHtml(options.sla_aprovacao)}.</p>` : ""}<p>Atrasos de aprovação, material ou acesso imputáveis à CONTRATANTE podem deslocar os prazos dependentes, mediante comunicação e replanejamento.</p>`),
    section(9, "Propriedade intelectual", `<p>${escapeHtml(intellectualPropertyClause(options))}</p>`),
    section(10, "Autorização de uso de imagem e portfólio", `<p>${escapeHtml(portfolioClause(options))}</p>`),
    section(11, "Confidencialidade", "<p>As partes tratarão como confidenciais as informações não públicas recebidas em razão deste contrato e limitarão seu uso à execução do objeto, ressalvadas divulgações exigidas por lei, ordem competente ou autorização expressa.</p>"),
    section(12, "Proteção de dados pessoais — LGPD", "<p>As partes tratarão dados pessoais apenas para finalidades relacionadas à execução dos serviços, em extensão necessária e com acesso limitado. Cada parte responderá pelos papéis e decisões que efetivamente assumir em cada operação, sem presunção genérica de que a CONTRATADA seja sempre controladora ou sempre operadora. Compartilhamentos serão limitados ao necessário para execução, cumprimento legal ou exercício regular de direitos. Encerrada a finalidade, os dados serão eliminados, anonimizados ou conservados quando houver fundamento legal, observadas medidas técnicas e administrativas compatíveis com o contexto.</p>"),
    section(13, "Rescisão e cancelamento", `<p>A rescisão deverá ser comunicada por escrito. ${escapeHtml(terminationText(scope))} O cancelamento não elimina obrigações anteriores nem autoriza retenção indevida de dados ou materiais.</p>`),
    section(14, "Inadimplemento e atrasos", "<p>O descumprimento deverá ser comunicado à parte responsável para regularização. Atrasos de pagamento podem suspender entregas futuras após aviso, respeitados os serviços já executados e sem criação, por este template, de multa ou juros não cadastrados.</p>"),
    section(15, "Disposições gerais", "<p>Alterações de escopo, preço, prazo ou condição essencial exigem registro expresso entre as partes. A tolerância pontual não implica renúncia de direito. A invalidade de uma disposição não prejudica as demais, quando preservável o objeto do contrato.</p>"),
    section(16, "Foro", `<p>Fica eleito o foro de <strong>${escapeHtml(options.foro)}</strong>, ressalvadas competências legais inderrogáveis, para dirimir controvérsias não resolvidas de forma consensual.</p>`),
    section(17, "Assinaturas", `<p>As partes declaram que leram e compreenderam este instrumento e poderão assiná-lo manualmente ou por solução eletrônica posteriormente adotada.</p><div class="signatures" data-pdf-block data-pdf-prefer-page data-pdf-keep-with-previous><div class="signature"><strong>${escapeHtml(contractor.razao_social)}</strong>${contractor.representante_nome ? `<span>${escapeHtml(contractor.representante_nome)}</span>` : ""}<span>CONTRATADA</span></div><div class="signature"><strong>${escapeHtml(client.nome_legal)}</strong>${client.representante_legal_nome ? `<span>${escapeHtml(client.representante_legal_nome)}</span>` : ""}<span>CONTRATANTE</span></div></div>`, "data-pdf-prefer-page"),
  ].join("");

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title><style>${CSS}</style></head><body data-pdf-layout="compact"><div class="brand-line"></div><header class="header" data-pdf-block><div class="header-top">${logo}<div class="meta">Emitido em ${escapeHtml(formatDateTime(snapshot.generated_at))}<br/>Template ${escapeHtml(snapshot.template_version)}<br/>Versão ${escapeHtml(snapshot.document_version)}</div></div><div class="number">Contrato nº ${escapeHtml(snapshot.numero_contrato)}</div><h1>${escapeHtml(title)}</h1></header><main class="content">${clauses}<div class="template-meta">Documento reproduzível pelo snapshot ${escapeHtml(snapshot.document_hash || "prévia sem hash persistido")}. Template operacional ${escapeHtml(snapshot.template_version)}.</div></main></body></html>`;
}

export const CONTRACT_RENDERERS = Object.freeze({
  next_contract_v1: renderNextContractV1,
});

export function contractDocumentToHtml(snapshot) {
  const renderer = snapshot && CONTRACT_RENDERERS[snapshot.template_version];
  if (!renderer) throw new Error("Versão do template de contrato não suportada.");
  return renderer(snapshot);
}

export function contractDocumentWithAcceptanceToHtml(snapshot, acceptance) {
  const html = contractDocumentToHtml(snapshot);
  if (!acceptance?.acceptedAt || !acceptance?.signerName) return html;
  const authLabel = acceptance.authMethod === "portal_pin_v1" ? "PIN do Portal do Cliente" : (acceptance.authMethod || "Portal do Cliente");
  const certificate = `
    <section class="acceptance-certificate" data-pdf-block data-pdf-prefer-page data-pdf-break-gutter="24">
      <h2 data-pdf-block data-pdf-break-gutter="12">COMPROVANTE DE ACEITE ELETRÔNICO</h2>
      <p data-pdf-block data-pdf-break-gutter="12">Este comprovante registra o aceite eletrônico da versão acima, sem alterar o conteúdo jurídico originalmente emitido.</p>
      <div class="acceptance-grid">
        <div class="acceptance-item"><strong>Signatário</strong>${escapeHtml(acceptance.signerName)}</div>
        ${acceptance.signerDocument ? `<div class="acceptance-item"><strong>Documento</strong>${escapeHtml(acceptance.signerDocument)}</div>` : ""}
        <div class="acceptance-item"><strong>Aceito em</strong>${escapeHtml(formatDateTime(acceptance.acceptedAt))}</div>
        <div class="acceptance-item"><strong>Autenticação</strong>${escapeHtml(authLabel)}</div>
      </div>
      <div class="acceptance-hash"><strong>Hash do documento:</strong> ${escapeHtml(snapshot.document_hash || "")}</div>
      ${acceptance.evidenceHash ? `<div class="acceptance-hash"><strong>Hash da evidência:</strong> ${escapeHtml(acceptance.evidenceHash)}</div>` : ""}
    </section>`;
  return html.replace("</main></body></html>", `${certificate}</main></body></html>`);
}

export function previewContractDocument(snapshot, callbacks = {}) {
  return previewPdfHtml({
    title: `Contrato-${snapshot.numero_contrato}-${snapshot.document_version}`,
    html: contractDocumentToHtml(snapshot),
    onDownload: callbacks.onDownload,
    onPrint: callbacks.onPrint,
  });
}
