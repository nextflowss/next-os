import { beforeEach, describe, expect, it, vi } from "vitest";
import { copyTextToClipboard } from "./clipboard";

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
});
