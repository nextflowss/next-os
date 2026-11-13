import { describe, expect, it } from "vitest";
import { roteiroPackageToText } from "./roteiroPackage";
import { deriveRevisionState } from "./roteiroRevisionState";

function video(num, titulo) {
  return {
    num,
    titulo,
    formato: "Reels",
    objetivo: "Conversão",
    duracao_alvo: "25s",
    gancho: `Gancho ${titulo}`,
    ideia: `Ideia ${titulo}`,
    takes: [
      { imagem: "Cena", enquadramento: "Plano médio", audio: "Fala", fala: `Fala ${titulo}`, tempo: "8s", texto_tela: titulo },
    ],
    cta: { fala: `CTA ${titulo}`, texto_tela: "CTA" },
    edicao: "Cortes simples",
    musica: "Leve",
    legenda: `Legenda ${titulo}`,
    versao_cliente: titulo,
  };
}

const original = [video(1, "V1 original"), video(2, "V2 original"), video(3, "V3 original"), video(4, "V4 original")];

describe("estado acumulado de revisão de roteiros", () => {
  it("mantém V3 pendente quando a IA não obedeceu e soma V2 ao pedido 'também'", () => {
    const messages = [
      { role: "assistant", content: roteiroPackageToText(original) },
      { role: "user", content: "Só não gostei do V3. Muda pra mim pra outro." },
      { role: "assistant", content: roteiroPackageToText(original) },
      { role: "user", content: "Troca a V2 também." },
    ];

    const state = deriveRevisionState(messages, original);
    expect(state.replacements).toEqual([2, 3]);
    expect(state.targets).toEqual([2, 3]);
  });

  it("remove V3 da pendência quando a resposta realmente alterou o V3", () => {
    const revisedV3 = [original[0], original[1], video(3, "V3 realmente novo"), original[3]];
    const messages = [
      { role: "assistant", content: roteiroPackageToText(original) },
      { role: "user", content: "Troca o V3." },
      { role: "assistant", content: roteiroPackageToText(revisedV3) },
      { role: "user", content: "Troca a V2 também." },
    ];

    const state = deriveRevisionState(messages, revisedV3);
    expect(state.replacements).toEqual([2]);
    expect(state.targets).toEqual([2]);
  });

  it("a instrução mais recente por vídeo substitui preservações anteriores", () => {
    const messages = [
      { role: "assistant", content: roteiroPackageToText(original) },
      { role: "user", content: "Gostei do V1 e V4. Troca V2 e V3." },
      { role: "user", content: "Atualiza V1 e V4 também." },
    ];

    const state = deriveRevisionState(messages, original);
    expect(state.preserved).toEqual([]);
    expect(state.replacements).toEqual([2, 3]);
    expect(state.updates).toEqual([1, 4]);
    expect(state.actions).toEqual({ 1: "update", 2: "replace", 3: "replace", 4: "update" });
  });
});
