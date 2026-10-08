import { handleRequest } from "../../base44/functions/publicPortfolio/handler.ts";

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

function setup(options: { fail?: boolean } = {}) {
  let cleaned = false;
  const works: Record<string, unknown>[] = [
    {
      id: "work-visible",
      nome_do_trabalho: "Case público",
      cliente_id: "private-client",
      visivel_no_site: true,
      destaque_home: true,
      ordem_exibicao: 1,
      capa: "https://cdn.example.com/cover.jpg",
    },
    {
      id: "work-hidden",
      nome_do_trabalho: "Case privado",
      visivel_no_site: false,
    },
  ];
  const media: Record<string, unknown>[] = [
    {
      id: "media-visible",
      trabalho_id: "work-visible",
      visivel_no_site: true,
      tipo_midia: "video",
      media_url: "https://cdn.example.com/video.mp4",
      metricas_json: JSON.stringify({
        connection: { token: "private" },
        available: { views: true, reach: false },
        insights: { views: { id: "private-insight-id" } },
      }),
    },
    {
      id: "media-hidden",
      trabalho_id: "work-visible",
      visivel_no_site: false,
    },
    {
      id: "media-orphan",
      trabalho_id: "work-hidden",
      visivel_no_site: true,
    },
  ];
  const deps = {
    createClient: () => ({
      asServiceRole: {
        entities: {
          Empresa: { filter: async () => [{ id: "empresa-1", is_plataforma: true, status: "ativa" }] },
          Trabalho: { filter: async () => { if (options.fail) throw new Error("private-database-error"); return works; } },
          MidiaPortfolio: { filter: async () => media, update: async () => ({}) },
          Catalogo: { filter: async () => [
            { id: "plan-visible", empresa_id: "empresa-1", nome_produto: "Plano Authority", visivel_no_site: true, status: "ativo", ordem_exibicao_site: 1, internal_secret: "private" },
            { id: "plan-hidden", empresa_id: "empresa-1", nome_produto: "Plano interno", visivel_no_site: false, status: "ativo" },
          ] },
        },
      },
      cleanup: () => { cleaned = true; },
    }),
  };
  return { deps, works, media, wasCleaned: () => cleaned };
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, any> };
}

Deno.test("portfolio público retorna somente registros visíveis e campos sanitizados", async () => {
  const state = setup();
  const response = await result(await handleRequest(new Request("http://nextos.test/publicPortfolio"), state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.works.length, 1);
  assertEquals(response.body.media.length, 1);
  assertEquals(response.body.works[0].nome_do_trabalho, "Case público");
  assert(!("cliente_id" in response.body.works[0]));
  assert(!response.body.media[0].metricas_json.includes("private"));
  assertEquals(JSON.parse(response.body.media[0].metricas_json), {
    available: { views: true, reach: false },
  });
  assert(state.wasCleaned());
});

Deno.test("capa manual prevalece sobre thumbnail automatica e fallback usa thumbnail estavel", async () => {
  const state = setup();
  state.media[0].thumbnail_storage_url = "https://cdn.example.com/stable.jpg";
  const request = new Request("http://nextos.test/publicPortfolio");

  const manual = await result(await handleRequest(request, state.deps));
  assertEquals(manual.body.works[0].capa, "https://cdn.example.com/cover.jpg");
  assertEquals(manual.body.media[0].thumbnail_url, "https://cdn.example.com/stable.jpg");

  state.works[0].capa = "";
  const automatic = await result(await handleRequest(request, state.deps));
  assertEquals(automatic.body.works[0].capa, "https://cdn.example.com/stable.jpg");
});

Deno.test("catálogo público usa a função já publicada e remove campos privados", async () => {
  const state = setup();
  const request = new Request("http://nextos.test/publicPortfolio", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation: "catalog" }),
  });
  const response = await result(await handleRequest(request, state.deps));
  assertEquals(response.status, 200);
  assertEquals(response.body.products.length, 1);
  assertEquals(response.body.products[0].nome_produto, "Plano Authority");
  assert(!("internal_secret" in response.body.products[0]));
  assert(state.wasCleaned());
});

Deno.test("erro interno do portfolio público não vaza detalhes", async () => {
  const state = setup({ fail: true });
  const response = await result(await handleRequest(new Request("http://nextos.test/publicPortfolio"), state.deps));
  assertEquals(response.status, 503);
  assert(!JSON.stringify(response.body).includes("private-database-error"));
  assert(state.wasCleaned());
});
