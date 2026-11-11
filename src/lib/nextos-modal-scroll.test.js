import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { installNextOSModalScrollLock } from "@/lib/nextos-modal-scroll";

async function flushMutationObserver() {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  document.documentElement.classList.remove("os-modal-open");
  document.body.innerHTML = "";
});

describe("Next OS modal scroll lock", () => {
  it("trava o scroll principal enquanto existir qualquer modal e libera ao fechar o ultimo", async () => {
    document.body.innerHTML = `
      <div class="os-app-shell">
        <main class="os-main-content"></main>
      </div>
    `;
    const main = document.querySelector(".os-main-content");
    const cleanup = installNextOSModalScrollLock(document);

    expect(main.classList.contains("os-main-content--modal-locked")).toBe(false);

    const first = document.createElement("div");
    first.className = "os-modal-overlay";
    document.body.appendChild(first);
    await flushMutationObserver();

    expect(main.classList.contains("os-main-content--modal-locked")).toBe(true);
    expect(document.documentElement.classList.contains("os-modal-open")).toBe(true);

    const second = document.createElement("div");
    second.className = "os-modal-overlay";
    document.body.appendChild(second);
    await flushMutationObserver();

    first.remove();
    await flushMutationObserver();
    expect(main.classList.contains("os-main-content--modal-locked")).toBe(true);

    second.remove();
    await flushMutationObserver();
    expect(main.classList.contains("os-main-content--modal-locked")).toBe(false);
    expect(document.documentElement.classList.contains("os-modal-open")).toBe(false);

    cleanup();
  });

  it("padroniza Radix e o modal operacional com a mesma politica", () => {
    const dialog = readFileSync("src/components/ui/dialog.jsx", "utf8");
    const alertDialog = readFileSync("src/components/ui/alert-dialog.jsx", "utf8");
    const operational = readFileSync("src/features/os/tarefas/OperationalCycleTaskModal.jsx", "utf8");
    const css = readFileSync("src/index.css", "utf8");

    expect(dialog).toContain("os-modal-overlay fixed inset-0");
    expect(alertDialog).toContain("os-modal-overlay fixed inset-0");
    expect(operational).toContain("os-modal-scroll min-h-0 flex-1");
    expect(css).toContain(".os-main-content--modal-locked");
    expect(css).toContain("html.os-modal-open");
    expect(css).toContain(":not(.os-modal-panel)");
    expect(css).not.toContain("overflow-y: auto !important;");
  });
});
