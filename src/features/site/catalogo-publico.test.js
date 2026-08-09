import { describe, expect, it } from "vitest";
import { sortCatalogByPrice } from "./catalogo-publico";

describe("catálogo público", () => {
  it("ordena cada linha do menor para o maior preço e deixa sob consulta por último", () => {
    const sorted = sortCatalogByPrice([
      { nome_produto: "C", preco: 1800 },
      { nome_produto: "Sob consulta", preco: 0, preco_tipo: "sob_consulta" },
      { nome_produto: "A", preco: 400 },
      { nome_produto: "B", preco: 800 },
    ]);
    expect(sorted.map((item) => item.nome_produto)).toEqual(["A", "B", "C", "Sob consulta"]);
  });
});
