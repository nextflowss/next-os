import { handleRequest } from "../../base44/functions/manageDriveLinkedFile/handler.ts";
import { ROLE_MAX_MODULES } from "../../base44/shared/nextos-access.ts";
import { encryptGoogleSecret } from "../../base44/shared/google-workspace.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("Unexpected value: " + JSON.stringify(actual));
}
const folderMime = "application/vnd.google-apps.folder";
const album = (id: string, name = "Imagens", props = {}) => ({ id, name, mimeType: folderMime, parents: ["final-root"], appProperties: props });
const photo = { id: "photo-1", name: "foto.jpg", mimeType: "image/jpeg", parents: ["album-1"] };

async function setup(options: { folders?: any[]; files?: any[]; nextPageFiles?: any[]; legacyInRoot?: boolean; initialCount?: number; confirmedDuringScan?: number; anotherPhoto?: boolean; wrongTenant?: boolean; existingUrl?: string; changedLink?: string } = {}) {
  const secret = "test-external-album-encryption";
  const encryptedAccess = await encryptGoogleSecret("test-access", secret);
  const encryptedRefresh = await encryptGoogleSecret("test-refresh", secret);
  Deno.env.set("NEXTOS_GOOGLE_TOKEN_KEY", secret);
  Deno.env.set("NEXT_GOOGLE_CLIENT_ID", "client-id");
  Deno.env.set("NEXT_GOOGLE_CLIENT_SECRET", "client-secret");
  const user = { id: "user-1", email: "admin@next.test", role: "user" };
  const profile = { id: "access-1", empresa_id: "empresa-a", user_id: user.id, email_normalizado: user.email, status: "ativo", papel: "admin", modulos_habilitados: [...ROLE_MAX_MODULES.admin], categorias_responsabilidade: [], arquivado: false };
  const piece = { id: "piece-1", empresa_id: "empresa-a", cliente_id: "client-1", projeto_id: "project-1", ciclo_mensal_id: "", nome_peca: "Galeria fotográfica", tipo_de_peca: "foto", controle_entregavel: "lote", quantidade_total: 15, quantidade_concluida: options.initialCount || 0, status_da_peca: "publicado", link_do_arquivo: options.existingUrl || "" };
  const patches: any[] = [];
  const requests: string[] = [];
  let reads = 0;
  const entities: Record<string, any> = {
    Empresa: {
      get: async (id: string) => id === "empresa-a" ? { id, nome: "Empresa", status: "ativa", plano: "business", arquivado: false } : null,
      filter: async () => [{ id: "empresa-a", nome: "Empresa", status: "ativa", plano: "business" }],
    },
    UsuarioAcesso: { get: async () => profile, filter: async () => [profile] },
    Cliente: { get: async () => ({ id: "client-1", empresa_id: "empresa-a" }) },
    Projeto: { get: async () => ({ id: "project-1", empresa_id: options.wrongTenant ? "empresa-b" : "empresa-a", cliente_id: "client-1", driveEntregaveisFolderId: "final-root" }) },
    PecaConteudo: {
      get: async () => {
        reads++;
        if (reads > 1 && options.changedLink) return { ...piece, link_do_arquivo: options.changedLink };
        if (reads === 2 && options.confirmedDuringScan !== undefined) piece.quantidade_concluida = options.confirmedDuringScan;
        return { ...piece };
      },
      filter: async () => options.anotherPhoto ? [piece, { ...piece, id: "piece-2", nome_peca: "Outra galeria" }] : [piece],
      update: async (_id: string, patch: any) => { patches.push(patch); Object.assign(piece, patch); return piece; },
    },
    GoogleConnection: {
      filter: async () => [{ id: "google-1", empresa_id: "empresa-a", status: "active", arquivado: false, drive_enabled: true, access_token_ciphertext: encryptedAccess.ciphertext, access_token_iv: encryptedAccess.iv, refresh_token_ciphertext: encryptedRefresh.ciphertext, refresh_token_iv: encryptedRefresh.iv, token_expires_at: "2099-01-01T00:00:00.000Z" }],
      update: async () => null,
    },
  };
  const deps = {
    createClient: () => ({ auth: { me: async () => user }, asServiceRole: { entities }, cleanup: () => {} }),
    fetch: async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      if (init?.method && init.method !== "GET") throw new Error("Discovery must not write to Google Drive");
      if (url.hostname !== "www.googleapis.com") throw new Error("Unexpected host");
      requests.push(url.toString());
      if (url.pathname === "/drive/v3/files/photo-1") return Response.json(options.legacyInRoot ? { ...photo, parents: ["final-root"] } : photo);
      const query = url.searchParams.get("q") || "";
      if (query.includes("'final-root' in parents")) return Response.json({ files: options.folders ?? [album("album-1")] });
      if (query.includes("'album-1' in parents")) return Response.json(url.searchParams.get("pageToken") === "page-2" ? { files: options.nextPageFiles ?? [] } : { files: options.files ?? [photo], ...(options.nextPageFiles ? { nextPageToken: "page-2" } : {}) });
      throw new Error("Unexpected query");
    },
    log: () => {},
  };
  return { piece, patches, requests, run: async () => {
    const response = await handleRequest(new Request("https://nextos.test/manageDriveLinkedFile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation: "discover_album", pecaId: "piece-1" }) }), deps as any);
    return { status: response.status, body: await response.json() };
  } };
}

Deno.test("descobre pasta de fotos externa sem tags do Next OS e vincula somente a pasta final", async () => {
  const s = await setup();
  const r = await s.run();
  equal(r.status, 200);
  equal(r.body.found, true);
  equal(r.body.linked, true);
  equal(r.body.webViewLink, "https://drive.google.com/drive/folders/album-1");
  equal(s.patches, [{ link_do_arquivo: r.body.webViewLink, quantidade_concluida: 1 }]);
  equal(s.piece.quantidade_concluida, 1);
  equal(s.piece.status_da_peca, "publicado");
  equal(s.requests.length, 2);
});

Deno.test("pasta vazia ou com arquivo que nao e imagem nao vira entrega", async () => {
  for (const files of [[], [{ ...photo, mimeType: "video/mp4" }], [{ ...photo, trashed: true }], [{ ...photo, parents: ["other-root"] }]]) {
    const s = await setup({ files });
    equal((await s.run()).body.state, "empty");
    equal(s.patches.length, 0);
  }
});

Deno.test("nao adivinha entre albuns duplicados nem compartilha pasta generica entre duas entregas", async () => {
  const a = await setup({ folders: [album("album-1"), album("album-2")] });
  equal((await a.run()).body.state, "ambiguous");
  equal(a.patches.length, 0);
  const b = await setup({ anotherPhoto: true });
  equal((await b.run()).body.state, "empty");
  equal(b.patches.length, 0);
});

Deno.test("ignora pasta de outro contexto, outro entregavel, ou upload incompleto", async () => {
  for (const folder of [
    { ...album("album-1"), parents: ["other-project"] },
    album("album-1", "Imagens", { nextos_project_id: "other-project" }),
    album("album-1", "Imagens", { nextos_piece_id: "other-piece" }),
    album("album-1", "Imagens", { nextos_bundle_state: "pending" }),
  ]) {
    const s = await setup({ folders: [folder] });
    equal((await s.run()).body.state, "empty");
    equal(s.patches.length, 0);
  }
});

Deno.test("bloqueia projeto de outro tenant antes de consultar Google", async () => {
  const s = await setup({ wrongTenant: true });
  equal((await s.run()).status, 404);
  equal(s.requests.length, 0);
  equal(s.patches.length, 0);
});

Deno.test("troca link legado de foto filha por pasta mas preserva link externo explicito e alteracao concorrente", async () => {
  const legacy = await setup({ existingUrl: "https://drive.google.com/file/d/photo-1/view" });
  equal((await legacy.run()).body.linked, true);
  equal(legacy.patches.length, 1);
  const rootLegacy = await setup({ existingUrl: "https://drive.google.com/file/d/photo-1/view", legacyInRoot: true });
  equal((await rootLegacy.run()).body.linked, true);
  equal(rootLegacy.piece.quantidade_concluida, 1);
  const external = await setup({ existingUrl: "https://example.com/galeria" });
  equal((await external.run()).body.found, true);
  equal(external.patches.length, 0);
  const race = await setup({ changedLink: "https://drive.google.com/drive/folders/new-album" });
  equal((await race.run()).body.linked, false);
  equal(race.patches.length, 0);
});

Deno.test("conta todas as paginas, deduplica imagens e limita progresso ao contratado", async () => {
  const files = Array.from({ length: 21 }, (_, i) => ({ ...photo, id: "img-" + i }));
  const s = await setup({ existingUrl: "https://drive.google.com/drive/folders/album-1", files: [...files.slice(0, 10), { ...photo, mimeType: "video/mp4" }], nextPageFiles: [files[0], ...files.slice(10), { ...photo, trashed: true }] });
  const result = await s.run();
  equal(result.status, 200);
  equal(result.body.imageCount, 21);
  equal(result.body.completedCount, 15);
  equal(s.patches, [{ quantidade_concluida: 15 }]);
  equal(s.piece.status_da_peca, "publicado");
  equal(s.piece.quantidade_total, 15);
});

Deno.test("reconta album ja vinculado inclusive quando fica vazio e nao regrava valores iguais", async () => {
  const href = "https://drive.google.com/drive/folders/album-1";
  const partial = await setup({ existingUrl: href, initialCount: 15, files: Array.from({ length: 7 }, (_, i) => ({ ...photo, id: "img-" + i })) });
  equal((await partial.run()).body.completedCount, 7);
  equal(partial.piece.quantidade_concluida, 7);
  const empty = await setup({ existingUrl: href, initialCount: 15, files: [] });
  equal((await empty.run()).body.completedCount, 0);
  equal(empty.piece.link_do_arquivo, href);
  equal(empty.piece.quantidade_concluida, 0);
  const unchanged = await setup({ existingUrl: href, initialCount: 1 });
  equal((await unchanged.run()).body.updated, false);
  equal(unchanged.patches.length, 0);
});

Deno.test("recontagem iniciada antes de um upload não regride 15/15 na mesma URL; remoção posterior é contabilizada", async () => {
  const href = "https://drive.google.com/drive/folders/album-1";
  const images = (count: number) => Array.from({ length: count }, (_, i) => ({ ...photo, id: "sample-" + i }));
  const late = await setup({ existingUrl: href, initialCount: 7, confirmedDuringScan: 15, files: images(7) });
  const skipped = await late.run();
  equal(skipped.body.state, "stale");
  equal(skipped.body.imageCount, undefined);
  equal(late.patches.length, 0);
  equal(late.piece.quantidade_concluida, 15);

  const later = await setup({ existingUrl: href, initialCount: 15, files: images(14) });
  const recounted = await later.run();
  equal(recounted.body.completedCount, 14);
  equal(later.piece.quantidade_concluida, 14);
});
