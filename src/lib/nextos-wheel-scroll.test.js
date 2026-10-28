import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canScrollVertically,
  installNextOSWheelScrollFallback,
  verticalScrollCandidates,
} from "@/lib/nextos-wheel-scroll";

function setScrollMetrics(element, { scrollHeight, clientHeight, scrollTop = 0 }) {
  Object.defineProperty(element, "scrollHeight", { configurable: true, value: scrollHeight });
  Object.defineProperty(element, "clientHeight", { configurable: true, value: clientHeight });
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    get() { return this.__testScrollTop || 0; },
    set(value) { this.__testScrollTop = value; },
  });
  element.scrollTop = scrollTop;
  element.scrollBy = vi.fn(({ top = 0 }) => {
    element.scrollTop += top;
  });
}

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("Next OS wheel scroll fallback", () => {
  it("identifica o scroll interno mais próximo e o scroll principal", () => {
    const root = document.createElement("div");
    const main = document.createElement("main");
    const inner = document.createElement("div");
    const child = document.createElement("button");

    root.appendChild(main);
    main.appendChild(inner);
    inner.appendChild(child);
    document.body.appendChild(root);

    main.style.overflowY = "auto";
    inner.style.overflowY = "auto";
    setScrollMetrics(main, { scrollHeight: 1200, clientHeight: 400 });
    setScrollMetrics(inner, { scrollHeight: 600, clientHeight: 200 });

    const candidates = verticalScrollCandidates(child, root);
    expect(candidates).toEqual([inner, main]);
    expect(canScrollVertically(inner, 100)).toBe(true);
  });

  it("usa fallback quando a roda não moveu nenhum container nativamente", async () => {
    const root = document.createElement("div");
    const main = document.createElement("main");
    const content = document.createElement("div");
    root.appendChild(main);
    main.appendChild(content);
    document.body.appendChild(root);

    main.style.overflowY = "auto";
    setScrollMetrics(main, { scrollHeight: 1600, clientHeight: 500, scrollTop: 100 });

    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });

    const cleanup = installNextOSWheelScrollFallback(root, main);
    content.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true }));

    expect(main.scrollBy).toHaveBeenCalledWith({ top: 120, left: 0, behavior: "auto" });
    expect(main.scrollTop).toBe(220);
    cleanup();
  });

  it("não duplica o movimento quando o navegador já rolou", () => {
    const root = document.createElement("div");
    const main = document.createElement("main");
    const content = document.createElement("div");
    root.appendChild(main);
    main.appendChild(content);
    document.body.appendChild(root);

    main.style.overflowY = "auto";
    setScrollMetrics(main, { scrollHeight: 1600, clientHeight: 500, scrollTop: 100 });

    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      main.scrollTop = 180;
      callback(0);
      return 1;
    });

    const cleanup = installNextOSWheelScrollFallback(root, main);
    content.dispatchEvent(new WheelEvent("wheel", { deltaY: 80, bubbles: true }));

    expect(main.scrollBy).not.toHaveBeenCalled();
    expect(main.scrollTop).toBe(180);
    cleanup();
  });
});
