import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { createWriteStream, mkdirSync, renameSync } from "node:fs";
import { pipeline } from "node:stream/promises";
const dir = resolve("qa-pdf-output");
export default defineConfig({
  plugins: [react(), {
    name: "nextos-offline-pdf-qa",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const match = /^\/__qa_(pdf|geometry)\/(desktop|mobile)$/.exec(request.url || "");
        if (request.method !== "POST" || !match) return next();
        mkdirSync(dir, { recursive: true });
        const destination = resolve(dir, match[2] + (match[1] === "geometry" ? "-geometry.json" : ".pdf"));
        try {
          await pipeline(request, createWriteStream(destination + ".partial"));
          renameSync(destination + ".partial", destination);
          response.writeHead(201).end();
        } catch {
          response.writeHead(500).end();
        }
      });
    },
  }],
  resolve: { alias: [
    { find: /^html2canvas$/, replacement: resolve("scripts/qa/proposta-visual-capture.mjs") },
    { find: "@", replacement: resolve("src") },
  ] },
  server: { host: "127.0.0.1", port: 4175, strictPort: true },
});
