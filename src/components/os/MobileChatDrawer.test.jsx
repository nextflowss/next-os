import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MobileChatDrawer } from "./MobileChatDrawer";

afterEach(cleanup);

describe("gaveta mobile de conversas", () => {
  it("mantem fechar fora da area clicavel de Novo e preserva rolagem do painel", () => {
    const close = vi.fn();
    render(
      <MobileChatDrawer open onClose={close}>
        <div className="os-ai-sidebar">
          <button type="button">Novo chat</button>
          <div className="overflow-y-auto">Conversa</div>
        </div>
      </MobileChatDrawer>
    );
    const dialog = screen.getByRole("dialog", { name: "Conversas" });
    const closeButtons = screen.getAllByRole("button", { name: "Fechar conversas" });
    const topButton = closeButtons.find((node) => node.textContent === "");
    expect(closeButtons).toHaveLength(2);
    expect(dialog.querySelector(".os-mobile-chat-drawer").className).toContain("flex-col");
    expect(closeButtons[1].parentElement.className).toContain("shrink-0");
    expect(closeButtons[1].className).not.toContain("absolute");
    expect(screen.getByRole("button", { name: "Novo chat" })).toBeTruthy();
    expect(dialog.querySelector(".overflow-y-auto")).toBeTruthy();
    fireEvent.click(closeButtons[1]);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("nao renderiza gaveta fechada", () => {
    render(<MobileChatDrawer open={false} onClose={() => {}}>Conteudo</MobileChatDrawer>);
    expect(screen.queryByRole("dialog", { name: "Conversas" })).toBeNull();
  });
});
