import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

function safeText(value: unknown, maxLength: number) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function publicProduct(item: Record<string, unknown>) {
  return {
    id: safeText(item.id, 100),
    nome_produto: safeText(item.nome_produto, 240),
    slug: safeText(item.slug, 240),
    linha: safeText(item.linha, 240),
    categoria_produto: safeText(item.categoria_produto, 80),
    tipo_contrato: safeText(item.tipo_contrato, 80),
    preco: Number.isFinite(Number(item.preco)) ? Number(item.preco) : 0,
    preco_tipo: safeText(item.preco_tipo, 40),
    ideal_para: safeText(item.ideal_para, 2000),
    servicos_incluidos: Array.isArray(item.servicos_incluidos)
      ? item.servicos_incluidos.map((value) => safeText(value, 240)).filter(Boolean).slice(0, 100)
      : [],
    entregaveis: Array.isArray(item.entregaveis)
      ? item.entregaveis.slice(0, 100).map((entry: Record<string, unknown>) => ({
        tipo: safeText(entry?.tipo, 80),
        nome: safeText(entry?.nome, 240),
        quantidade: Math.max(0, Number(entry?.quantidade) || 0),
        duracao_max_segundos: Math.max(0, Number(entry?.duracao_max_segundos) || 0),
        controle: safeText(entry?.controle, 40),
      }))
      : [],
    preco_publico_resumo: safeText(item.preco_publico_resumo, 500),
    faixa_preco_publica: safeText(item.faixa_preco_publica, 500),
    entrega_padrao: safeText(item.entrega_padrao, 2000),
    inclui: safeText(item.inclui, 5000),
    nao_inclui: safeText(item.nao_inclui, 5000),
    minimo_meses: Math.max(0, Number(item.minimo_meses) || 0),
    resumo_comercial: safeText(item.resumo_comercial, 3000),
    beneficios_comerciais: safeText(item.beneficios_comerciais, 5000),
    destaque_site: item.destaque_site === true,
    ordem_exibicao_site: Math.max(0, Number(item.ordem_exibicao_site) || 0),
    imagem_capa_site: safeText(item.imagem_capa_site, 5000),
    status: "ativo",
    visivel_no_site: true,
  };
}

export type PublicSiteDependencies = {
  createClient: (request: Request) => any;
};

const defaultDependencies: PublicSiteDependencies = {
  createClient: createClientFromRequest,
};

async function platformCompanyId(base44: any) {
  const rows = await base44.asServiceRole.entities.Empresa.filter({ is_plataforma: true, status: "ativa" }, "-created_date", 5);
  return String((Array.isArray(rows) ? rows[0] : null)?.id || "");
}

async function catalogResponse(base44: any) {
  const empresaId = await platformCompanyId(base44);
  const rows = empresaId ? await base44.asServiceRole.entities.Catalogo.filter({ empresa_id: empresaId }, "ordem_exibicao_site", 200) : [];
  const products = rows
    .filter((item: Record<string, unknown>) => (
      item.visivel_no_site === true
      && item.status === "ativo"
      && item.arquivado !== true
    ))
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) => (
      Number(a.ordem_exibicao_site || 0) - Number(b.ordem_exibicao_site || 0)
    ))
    .map(publicProduct);

  return Response.json(
    { products },
    {
      status: 200,
      headers: {
        "cache-control": "public, max-age=30, stale-while-revalidate=120",
        "x-content-type-options": "nosniff",
      },
    },
  );
}

async function contactResponse(base44: any, body: Record<string, unknown>) {
  if (safeText(body.website, 200)) {
    return Response.json({ sent: true }, { status: 200 });
  }

  const nome = safeText(body.nome, 160);
  const email = safeText(body.email, 254).toLowerCase();
  const mensagem = safeText(body.mensagem, 5000);
  if (nome.length < 2 || !isValidEmail(email) || mensagem.length < 5) {
    return Response.json(
      { error: "Preencha nome, e-mail e mensagem corretamente.", code: "INVALID_CONTACT_FORM" },
      { status: 400 },
    );
  }

  const empresaId = await platformCompanyId(base44);
  const configs = empresaId ? await base44.asServiceRole.entities.AppConfig.filter({ empresa_id: empresaId }, undefined, 20) : [];
  const config = configs.find((item: Record<string, unknown>) => item.config_key === "next_legal_contracting_party")
    || configs.find((item: Record<string, unknown>) => isValidEmail(safeText(item.email, 254)));
  const recipient = safeText(config?.email, 254).toLowerCase();
  if (!isValidEmail(recipient)) throw new Error("CONTACT_RECIPIENT_NOT_CONFIGURED");

  const safeName = escapeHtml(nome);
  const safeEmail = escapeHtml(email);
  const safeMessage = escapeHtml(mensagem).replaceAll("\n", "<br />");
  await base44.integrations.Core.SendEmail({
    to: recipient,
    subject: `Novo contato pelo site — ${nome}`,
    body: `<h2>Novo contato pelo site da Next</h2><p><strong>Nome:</strong> ${safeName}</p><p><strong>E-mail:</strong> ${safeEmail}</p><p><strong>Mensagem:</strong><br />${safeMessage}</p>`,
    from_name: "Next",
  });

  let confirmationSent = false;
  try {
    await base44.integrations.Core.SendEmail({
      to: email,
      subject: "Recebemos sua mensagem — Next",
      body: `<p>Olá, ${safeName}.</p><p>Recebemos sua mensagem e nossa equipe responderá em breve.</p><p><strong>Sua mensagem:</strong><br />${safeMessage}</p>`,
      from_name: "Next",
    });
    confirmationSent = true;
  } catch {
    confirmationSent = false;
  }

  return Response.json({ sent: true, confirmationSent }, { status: 200 });
}

export async function handleRequest(
  request: Request,
  deps: PublicSiteDependencies = defaultDependencies,
) {
  const base44 = deps.createClient(request);

  try {
    const body = await request.json().catch(() => ({})) as Record<string, unknown>;
    const operation = safeText(body.operation, 40);

    if (operation === "catalog") return await catalogResponse(base44);
    if (operation === "contact") return await contactResponse(base44, body);

    return Response.json(
      { error: "Operação pública inválida.", code: "INVALID_PUBLIC_OPERATION" },
      { status: 400 },
    );
  } catch {
    return Response.json(
      { error: "Não foi possível concluir a solicitação agora.", code: "PUBLIC_SITE_UNAVAILABLE" },
      { status: 503 },
    );
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
