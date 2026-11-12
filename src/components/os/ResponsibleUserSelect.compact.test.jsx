import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  directory: [
    {
      id: "owner",
      user_id: "user-owner",
      nome: "Jacob Moraes",
      status: "ativo",
      arquivado: false,
      papel: "admin",
      categorias_responsabilidade: ["estrategia_marketing"],
      eligibleResources: ["Tarefa"],
    },
    {
      id: "editor",
      user_id: "user-editor",
      nome: "Douglas Angel",
      status: "ativo",
      arquivado: false,
      papel: "producao",
      categorias_responsabilidade: ["edicao"],
      eligibleResources: ["Tarefa"],
    },
  ],
}));

vi.mock("@/hooks/next-os/useNextOS", () => ({
  useResponsibleDirectory: () => ({
    data: mocks.directory,
    isPending: false,
    isError: false,
  }),
}));

import { ResponsibleUserSelect } from "./ResponsibleUserSelect";

describe("ResponsibleUserSelect compacto", () => {
  beforeEach(() => vi.clearAllMocks());

  it("mostra apenas resumo ate o usuario pedir para alterar", () => {
    render(
      <ResponsibleUserSelect
        resource="Tarefa"
        value="owner"
        onChange={vi.fn()}
        compact
        required
        label="Planejamento e roteiros"
        recommendedCategory="estrategia_marketing"
      />,
    );

    expect(screen.getByText("Jacob Moraes")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Alterar" })).toBeTruthy();
    expect(screen.queryByPlaceholderText("Buscar por nome...")).toBeNull();
  });

  it("fecha novamente depois de escolher um responsavel unico", () => {
    const onChange = vi.fn();
    render(
      <ResponsibleUserSelect
        resource="Tarefa"
        value="owner"
        onChange={onChange}
        compact
        required
        label="Edição"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Alterar" }));
    expect(screen.getByPlaceholderText("Buscar por nome...")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Douglas Angel/ }));

    expect(onChange).toHaveBeenCalledWith("editor", expect.objectContaining({ nome: "Douglas Angel" }));
    expect(screen.queryByPlaceholderText("Buscar por nome...")).toBeNull();
  });

  it("permite concluir selecao multipla sem fechar a cada pessoa", () => {
    const onChange = vi.fn();
    render(
      <ResponsibleUserSelect
        resource="Tarefa"
        value={[]}
        onChange={onChange}
        compact
        multiple
        required
        label="Gravação"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Selecionar" }));
    fireEvent.click(screen.getByRole("button", { name: /Jacob Moraes/ }));
    expect(onChange).toHaveBeenCalledWith(["owner"], expect.objectContaining({ id: "owner" }));
    expect(screen.getByPlaceholderText("Buscar por nome...")).toBeTruthy();
  });
});
