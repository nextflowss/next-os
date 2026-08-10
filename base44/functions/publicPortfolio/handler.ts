import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

const PUBLIC_METRICS = [
  "views",
  "reach",
  "saved",
  "shares",
  "total_interactions",
  "likes",
  "comments",
];

function safeText(value: unknown, maxLength = 5000) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function safeUrl(value: unknown) {
  const candidate = safeText(value, 5000);
  if (!candidate) return "";
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function safeNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function safeMetricDiagnostics(value: unknown) {
  try {
    const parsed = JSON.parse(safeText(value, 100_000));
    const available = Object.fromEntries(
      PUBLIC_METRICS
        .filter((metric) => typeof parsed?.available?.[metric] === "boolean")
        .map((metric) => [metric, parsed.available[metric]]),
    );
    return JSON.stringify({ available });
  } catch {
    return JSON.stringify({ available: {} });
  }
}

function publicWork(work: Record<string, unknown>) {
  return {
    id: safeText(work.id, 100),
    nome_do_trabalho: safeText(work.nome_do_trabalho, 240),
    slug: safeText(work.slug, 240),
    categoria: safeText(work.categoria, 240),
    resumo: safeText(work.resumo),
    desafio: safeText(work.desafio),
    solucao: safeText(work.solucao),
    servicos_prestados: safeText(work.servicos_prestados),
    materiais_produzidos: safeText(work.materiais_produzidos),
    resultados: safeText(work.resultados),
    capa: safeUrl(work.capa),
    galeria: safeText(work.galeria, 20_000),
    destaque_home: work.destaque_home === true,
    visivel_no_site: true,
    ordem_exibicao: safeNumber(work.ordem_exibicao),
  };
}

function publicMedia(media: Record<string, unknown>) {
  return {
    id: safeText(media.id, 100),
    trabalho_id: safeText(media.trabalho_id, 100),
    origem: safeText(media.origem, 40),
    tipo_vinculo: safeText(media.tipo_vinculo, 40),
    metricas_origem: safeText(media.metricas_origem, 40),
    autor_original: safeText(media.autor_original, 240),
    instagram_product_type: safeText(media.instagram_product_type, 80),
    tipo_midia: safeText(media.tipo_midia, 40),
    formato: safeText(media.formato, 20),
    media_url: safeUrl(media.media_url),
    thumbnail_url: safeUrl(media.thumbnail_url),
    permalink: safeUrl(media.permalink),
    legenda: safeText(media.legenda, 10_000),
    data_publicacao: safeText(media.data_publicacao, 80),
    username: safeText(media.username, 240),
    views: safeNumber(media.views),
    reach: safeNumber(media.reach),
    likes: safeNumber(media.likes),
    comments: safeNumber(media.comments),
    saved: safeNumber(media.saved),
    shares: safeNumber(media.shares),
    total_interactions: safeNumber(media.total_interactions),
    metricas_json: safeMetricDiagnostics(media.metricas_json),
    score_portfolio: safeNumber(media.score_portfolio),
    visivel_no_site: true,
    destaque: media.destaque === true,
    ordem_exibicao: safeNumber(media.ordem_exibicao),
  };
}

export type PublicPortfolioDependencies = {
  createClient: (request: Request) => any;
};

const defaultDependencies: PublicPortfolioDependencies = {
  createClient: createClientFromRequest,
};

export async function handleRequest(
  request: Request,
  deps: PublicPortfolioDependencies = defaultDependencies,
) {
  const base44 = deps.createClient(request);

  try {
    const entities = base44.asServiceRole.entities;
    const [works, media] = await Promise.all([
      entities.Trabalho.list("ordem_exibicao", 100),
      entities.MidiaPortfolio.list("ordem_exibicao", 300),
    ]);

    const visibleWorks = works
      .filter((work: Record<string, unknown>) => work.visivel_no_site === true && work.arquivado !== true)
      .sort((a: Record<string, unknown>, b: Record<string, unknown>) => safeNumber(a.ordem_exibicao) - safeNumber(b.ordem_exibicao));

    const visibleIds = new Set(visibleWorks.map((work: Record<string, unknown>) => String(work.id)));
    const visibleMedia = media
      .filter((item: Record<string, unknown>) => item.visivel_no_site === true && visibleIds.has(String(item.trabalho_id)))
      .sort((a: Record<string, unknown>, b: Record<string, unknown>) => (
        safeNumber(a.ordem_exibicao) - safeNumber(b.ordem_exibicao)
        || safeNumber(b.score_portfolio) - safeNumber(a.score_portfolio)
      ));

    return Response.json(
      {
        works: visibleWorks.map(publicWork),
        media: visibleMedia.map(publicMedia),
      },
      {
        status: 200,
        headers: {
          "cache-control": "public, max-age=30, stale-while-revalidate=120",
          "x-content-type-options": "nosniff",
        },
      },
    );
  } catch {
    return Response.json(
      { error: "Não foi possível carregar o portfólio agora.", code: "PUBLIC_PORTFOLIO_UNAVAILABLE" },
      { status: 503 },
    );
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
