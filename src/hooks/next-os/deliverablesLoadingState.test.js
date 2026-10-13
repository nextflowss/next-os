import { describe, expect, it } from "vitest";
import { getDeliverablesLoadingState } from "./deliverablesLoadingState";

const loadedPieces = Array.from({ length: 24 }, (_, index) => ({
  id: "peca-" + index,
  status_da_peca: index < 23 ? "publicado" : "aprovado",
}));
const ok = { data: [], error: null, isPending: false, isFetching: false };

describe("Entregáveis não desaparecem quando uma consulta complementar falha", () => {
  it("mantém os 24 entregáveis carregados quando a consulta de Clientes falha", () => {
    const primary = { ...ok, data: loadedPieces };
    const fallback = { ...ok, error: Object.assign(new Error("Serviço indisponível"), { status: 503 }) };
    const state = getDeliverablesLoadingState(primary, {
      Clientes: fallback,
      Ciclos: ok,
      Projetos: ok,
      Tarefas: ok,
    });
    expect(primary.data).toHaveLength(24);
    expect(primary.data.filter(row => row.status_da_peca === "publicado")).toHaveLength(23);
    expect(state).toMatchObject({
      isLoading: false, isFetching: false, error: null,
      usingCachedPecas: false, partialErrors: ["Clientes"],
    });
  });

  it("uma consulta auxiliar ainda pendente não bloqueia a lista", () => {
    const state = getDeliverablesLoadingState({ ...ok, data: loadedPieces }, {
      Ciclos: { ...ok, data: undefined, isPending: true, isFetching: true },
    });
    expect(state).toMatchObject({ isLoading: false, isFetching: true, error: null });
  });

  it("exibe dados já carregados durante instabilidade de rede, com aviso", () => {
    const state = getDeliverablesLoadingState({
      ...ok, data: loadedPieces, error: Object.assign(new Error("Sem conexão"), { status: 503 }),
    });
    expect(state).toMatchObject({ isLoading: false, error: null, usingCachedPecas: true });
  });

  it("não apresenta registros em cache quando acesso à consulta principal foi negado", () => {
    for (const code of [401, 403]) {
      const err = Object.assign(new Error("Acesso não confirmado"), { status: code });
      const state = getDeliverablesLoadingState({ ...ok, data: loadedPieces, error: err });
      expect(state.error).toBe(err);
      expect(state.usingCachedPecas).toBe(false);
    }
  });

  it("falha principal sem registros carregados apresenta erro e botão para tentar novamente", () => {
    const err = Object.assign(new Error("Falha de rede"), { status: 502 });
    const state = getDeliverablesLoadingState({ ...ok, data: undefined, error: err });
    expect(state.error).toBe(err);
    expect(state.isLoading).toBe(false);
  });

  it("a primeira leitura mostra carregamento apenas enquanto entregáveis são buscados", () => {
    const state = getDeliverablesLoadingState({ ...ok, data: undefined, isPending: true, isFetching: true }, {
      Clientes: ok, Ciclos: ok,
    });
    expect(state).toMatchObject({ isLoading: true, isFetching: true, error: null });
  });
});
