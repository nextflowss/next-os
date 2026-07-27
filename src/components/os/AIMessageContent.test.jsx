import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AIMessageContent } from "./AIMessageContent";

afterEach(cleanup);

describe("AIMessageContent", () => {
  it("renderiza tabela Markdown GFM em container com overflow horizontal", () => {
    const { container } = render(<AIMessageContent content={`Conclusão curta.\n\n| Item | Valor |\n| --- | ---: |\n| Site | R$ 1.000,00 |`} />);

    expect(container.querySelector("table")).toBeTruthy();
    const wrapper = container.querySelector("[data-ai-table-container]");
    expect(wrapper).toBeTruthy();
    expect(wrapper.className).toContain("overflow-x-auto");
    expect(screen.getByText("R$ 1.000,00")).toBeTruthy();
  });

  it("não executa nem injeta HTML recebido da IA", () => {
    globalThis.__aiHtmlExecuted = false;
    const { container } = render(<AIMessageContent content={'<img src=x onerror="globalThis.__aiHtmlExecuted=true"><script>globalThis.__aiHtmlExecuted=true</script>Texto seguro'} />);

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(globalThis.__aiHtmlExecuted).toBe(false);
  });

  it("remove links com protocolo inseguro", () => {
    const { container } = render(<AIMessageContent content="[clique](javascript:alert(1))" />);
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByText("clique")).toBeTruthy();
  });

  it("renderiza conteúdo legado já normalizado sem mostrar envelope", () => {
    render(<AIMessageContent content={JSON.stringify({ content: "## Título\n\nTexto" })} />);
    expect(screen.getByRole("heading", { name: "Título" })).toBeTruthy();
    expect(screen.queryByText(/\{"content"/)).toBeNull();
  });
});
