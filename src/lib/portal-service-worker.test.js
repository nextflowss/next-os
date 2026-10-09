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
      location: { origin: "https://nextflowss.com" },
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

describe("manifesto individual do cliente via Service Worker", () => {
  it("inicia o app instalado no portal permanente, nunca no login administrativo", async () => {
    const worker = createWorker();
    const token = "c".repeat(64);
    let reply;
    worker.fetch({
      request: { method: "GET", url: `https://nextflowss.com/portal-client.webmanifest?token=${token}` },
      respondWith: (value) => { reply = value; },
    });
    const response = await reply;
    const manifest = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/manifest+json");
    expect(manifest.start_url).toBe(`/acompanhar/${token}`);
    expect(manifest.id).toBe(manifest.start_url);
    expect(manifest.scope).toBe("/acompanhar/");
    expect(manifest.display).toBe("standalone");
    expect(JSON.stringify(manifest)).not.toContain("PIN");
    expect(JSON.stringify(manifest)).not.toContain("/entrar");
    expect(manifest.icons).toHaveLength(2);
  });

  it("não responde manifesto de portal para token inválido", async () => {
    const worker = createWorker();
    let response;
    worker.fetch({
      request: { method: "GET", url: "https://nextflowss.com/portal-client.webmanifest?token=../../entrar" },
      respondWith: (value) => { response = value; },
    });
    expect(response.status).toBe(404);
  });
});
