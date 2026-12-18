import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(resolve("public/service-worker.js"), "utf8");

class TestResponse {
  constructor(body, options = {}) {
    this.body = body;
    this.status = options.status ?? 200;
    this.headers = new Map(Object.entries(options.headers || {}));
  }
  async json() { return JSON.parse(this.body); }
  static error() { return { type: "error", status: 0 }; }
}

function createWorker({ cacheStorage = {}, network = vi.fn(), claim = () => undefined, skipWaiting = () => undefined } = {}) {
  const callbacks = {};
  runInNewContext(source, {
    self: {
      location: { origin: "http://localhost" },
      addEventListener: (name, handler) => { callbacks[name] = handler; },
      skipWaiting,
      clients: { claim },
    },
    URL,
    Request,
    Response: TestResponse,
    caches: cacheStorage,
    fetch: network,
  });
  return callbacks;
}

describe("manifesto global do Portal do Cliente via Service Worker", () => {
  it("inicia o app instalado sempre em /portal", async () => {
    const worker = createWorker();
    let reply;
    worker.fetch({
      request: { method: "GET", url: "http://localhost/portal-client.webmanifest?v=2" },
      respondWith: (value) => { reply = value; },
    });
    const response = await reply;
    const manifest = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/manifest+json");
    expect(manifest.start_url).toBe("/portal");
    expect(manifest.id).toBe("/portal");
    expect(manifest.scope).toBe("/portal");
    expect(manifest.display).toBe("standalone");
    expect(JSON.stringify(manifest)).not.toContain("PIN");
    expect(JSON.stringify(manifest)).not.toContain("/entrar");
    expect(manifest.icons).toHaveLength(2);
  });

  it("não depende de token do cliente para responder o manifesto", async () => {
    const worker = createWorker();
    let reply;
    worker.fetch({
      request: { method: "GET", url: "http://localhost/portal-client.webmanifest?token=../../entrar" },
      respondWith: (value) => { reply = value; },
    });
    const response = await reply;
    expect(response.status).toBe(200);
    expect((await response.json()).start_url).toBe("/portal");
  });
});

describe("isolamento do cache offline do Next OS", () => {
  const fetchEvent = (worker, url, method = "GET") => {
    let reply;
    worker.fetch({ request: { url, method }, respondWith: (value) => { reply = value; } });
    return reply;
  };

  it("rejeita uma instalação sem precache obrigatório sem solicitar a troca do worker", async () => {
    const skipWaiting = vi.fn();
    const remove = vi.fn();
    const claim = vi.fn();
    const addAll = vi.fn().mockRejectedValue(new Error("offline"));
    const worker = createWorker({ claim, skipWaiting, cacheStorage: {
      open: async () => ({ addAll }),
      delete: remove,
    } });
    let installation;
    worker.install({ waitUntil: (value) => { installation = value; } });
    await expect(installation).rejects.toThrow("offline");
    expect(skipWaiting).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
  });

  it("só solicita a troca após concluir todo o precache sem credenciais", async () => {
    const skipWaiting = vi.fn();
    let release, capture;
    const ready = new Promise((resolve) => { release = resolve; });
    const started = new Promise((resolve) => { capture = resolve; });
    const addAll = vi.fn((requests) => { capture(requests); return ready; });
    const worker = createWorker({ skipWaiting, cacheStorage: { open: async () => ({ addAll }) } });
    let installation;
    worker.install({ waitUntil: (value) => { installation = value; } });
    const requests = await started;
    expect(skipWaiting).not.toHaveBeenCalled();
    expect(requests).toHaveLength(6);
    expect(requests.every((request) => request.credentials === "omit")).toBe(true);
    release();
    await installation;
    expect(skipWaiting).toHaveBeenCalledTimes(1);
  });

  it("remove somente caches versionados antigos do Next OS e aguarda a ativação", async () => {
    const remove = vi.fn(async () => true);
    const claim = vi.fn();
    const worker = createWorker({ claim, cacheStorage: {
      keys: async () => ["next-os-shell-v7", "next-os-shell-v8", "next-os-shell-v9", "other-app", "next-os-shell-custom"],
      delete: remove,
    } });
    let activation;
    worker.activate({ waitUntil: (value) => { activation = value; } });
    expect(claim).not.toHaveBeenCalled();
    await activation;
    expect(remove.mock.calls.map(([name]) => name)).toEqual(["next-os-shell-v7", "next-os-shell-v8"]);
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it("usa a rede primeiro e somente o cache próprio para o shell offline", async () => {
    const cached = { body: "shell" };
    const live = { body: "live" };
    const match = vi.fn(async () => cached);
    const network = vi.fn().mockResolvedValueOnce(live).mockRejectedValueOnce(new Error("offline"));
    const worker = createWorker({ cacheStorage: { match }, network });
    const url = "http://localhost/portal";
    expect(await fetchEvent(worker, url)).toBe(live);
    expect(match).not.toHaveBeenCalled();
    expect(await fetchEvent(worker, url)).toBe(cached);
    expect(match).toHaveBeenCalledWith({ url, method: "GET" }, { cacheName: "next-os-shell-v9" });
  });

  it("não intercepta API, token, origem externa nem gravações", () => {
    const match = vi.fn();
    const network = vi.fn();
    const worker = createWorker({ cacheStorage: { match }, network });
    expect(fetchEvent(worker, "http://localhost/api/private")).toBeUndefined();
    expect(fetchEvent(worker, "http://localhost/portal?token=fixture")).toBeUndefined();
    expect(fetchEvent(worker, "https://external.example/portal")).toBeUndefined();
    expect(fetchEvent(worker, "http://localhost/portal", "POST")).toBeUndefined();
    expect(match).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it("retorna um erro de rede válido quando o shell não está disponível ou o cache falha", async () => {
    const match = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("cache unavailable"));
    const worker = createWorker({ cacheStorage: { match }, network: vi.fn().mockRejectedValue(new Error("offline")) });
    expect(await fetchEvent(worker, "http://localhost/portal")).toMatchObject({ type: "error", status: 0 });
    expect(await fetchEvent(worker, "http://localhost/portal")).toMatchObject({ type: "error", status: 0 });
  });
});
