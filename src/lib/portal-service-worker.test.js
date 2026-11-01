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
}

function createWorker() {
  const callbacks = {};
  runInNewContext(source, {
    self: {
      location: { origin: "http://localhost" },
      addEventListener: (name, handler) => { callbacks[name] = handler; },
      skipWaiting: () => undefined,
      clients: { claim: () => undefined },
    },
    URL,
    Response: TestResponse,
    caches: {},
    fetch: vi.fn(),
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
