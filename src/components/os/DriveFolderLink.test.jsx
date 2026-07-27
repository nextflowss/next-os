import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DriveFolderLink } from "./DriveFolderLink";

describe("DriveFolderLink", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
  });

  it("renderiza link real, selecionável e seguro", () => {
    render(<DriveFolderLink url="https://drive.test/folder" label="Pasta mensal" />);
    const link = screen.getByRole("link", { name: "https://drive.test/folder" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    expect(link.className).toContain("select-text");
  });

  it("copia o link e oferece criação/tentativa quando vazio", async () => {
    const { rerender } = render(<DriveFolderLink url="https://drive.test/folder" />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Copiar link/i })); await Promise.resolve(); });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("https://drive.test/folder");

    const retry = vi.fn();
    rerender(<DriveFolderLink url="" onCreate={retry} createLabel="Tentar novamente" />);
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
