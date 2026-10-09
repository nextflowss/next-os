import { beforeEach, describe, expect, it, vi } from "vitest";
import { copyTextToClipboard, copyDeferredTextFromGesture } from "./clipboard";

describe("copyTextToClipboard", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: vi.fn().mockReturnValue(true),
    });
  });

  it("usa a Clipboard API quando disponível", async () => {
    await expect(copyTextToClipboard("https://nextflowss.com/acompanhar/teste")).resolves.toBe(true);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("https://nextflowss.com/acompanhar/teste");
    expect(document.execCommand).not.toHaveBeenCalled();
  });

  it("usa fallback compatível quando o navegador bloqueia a Clipboard API", async () => {
    navigator.clipboard.writeText.mockRejectedValueOnce(new DOMException("Not allowed", "NotAllowedError"));

    await expect(copyTextToClipboard("https://nextflowss.com/acompanhar/teste")).resolves.toBe(true);
    expect(document.execCommand).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea[aria-hidden='true']")).toBeNull();
  });

  it("copia o link remoto sem esperar pelo servidor antes de ativar o Safari", async () => {
    let resolveLink;
    const linkPromise = new Promise((resolve) => { resolveLink = resolve; });
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write, writeText: vi.fn() } });
    vi.stubGlobal("ClipboardItem", class {
      constructor(items) { this.items = items; }
    });
    try {
      const copying = copyDeferredTextFromGesture(linkPromise);
      expect(write).toHaveBeenCalledTimes(1);
      const item = write.mock.calls[0][0][0];
      resolveLink("https://nextflowss.com/acompanhar/" + "a".repeat(64));
      const result = await copying;
      expect(result.copied).toBe(true);
      expect((await item.items["text/plain"]).type).toBe("text/plain");
      expect(await (await item.items["text/plain"]).text()).toBe(result.text);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("devolve o link para cópia manual se o iPhone bloquear ambas as APIs", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      write: vi.fn().mockRejectedValue(new Error("NotAllowedError")),
      writeText: vi.fn().mockRejectedValue(new Error("NotAllowedError")),
    } });
    document.execCommand.mockReturnValue(false);
    vi.stubGlobal("ClipboardItem", class { constructor(items) { this.items = items; } });
    try {
      const url = "https://nextflowss.com/acompanhar/teste";
      expect(await copyDeferredTextFromGesture(Promise.resolve(url))).toEqual({ copied: false, text: url });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
