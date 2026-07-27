// @ts-nocheck
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const AI_RENDERERS = [
  "../../pages/os/OSCentralIA.jsx",
  "../../pages/os/OSPropostas.jsx",
  "../../features/os/roteiros/RoteiroIAChat.jsx",
  "../../features/os/shared/ResumoDiaIAModal.jsx",
  "./AIMessageContent.jsx",
];

describe("segurança da renderização de IA", () => {
  it.each(AI_RENDERERS)("%s não usa dangerouslySetInnerHTML", (relativePath) => {
    const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
    expect(source).not.toMatch(/dangerouslySetInnerHTML/);
  });
});
