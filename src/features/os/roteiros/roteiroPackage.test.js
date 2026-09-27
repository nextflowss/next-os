import { describe, expect, it } from "vitest";
import {
  latestPackageApproval,
  makePackageApprovalMarker,
  mergeRoteiroPackage,
  parsePackageApprovalMarker,
  resolveRevisionTargets,
} from "./roteiroPackage";

const video = (num, titulo) => ({ num, titulo, legenda: `Legenda ${num}`, takes: [{ fala: `Fala ${num}` }] });

describe("roteiroPackage", () => {
  it("preserva V8 e substitui somente V6 e V7", () => {
    const current = [video(6, "V6 antigo"), video(7, "V7 antigo"), video(8, "V8 aprovado")];
    const incoming = [video(1, "V6 novo"), video(2, "V7 novo")];

    const merged = mergeRoteiroPackage(current, incoming, [6, 7]);

    expect(merged.map((item) => item.num)).toEqual([6, 7, 8]);
    expect(merged.find((item) => item.num === 6)?.titulo).toBe("V6 novo");
    expect(merged.find((item) => item.num === 7)?.titulo).toBe("V7 novo");
    expect(merged.find((item) => item.num === 8)?.titulo).toBe("V8 aprovado");
  });

  it("ignora alterações acidentais no vídeo preservado quando a IA devolve o pacote inteiro", () => {
    const current = [video(6, "V6 antigo"), video(7, "V7 antigo"), video(8, "V8 aprovado")];
    const incoming = [video(6, "V6 novo"), video(7, "V7 novo"), video(8, "V8 alterado por engano")];

    const merged = mergeRoteiroPackage(current, incoming, [6, 7]);

    expect(merged.find((item) => item.num === 6)?.titulo).toBe("V6 novo");
    expect(merged.find((item) => item.num === 7)?.titulo).toBe("V7 novo");
    expect(merged.find((item) => item.num === 8)?.titulo).toBe("V8 aprovado");
  });

  it("entende 'gostei do V8, atualiza os outros dois'", () => {
    const current = [video(6, "V6"), video(7, "V7"), video(8, "V8")];
    const plan = resolveRevisionTargets("Gostei do V8. Atualiza os outros dois.", current);

    expect(plan.preserved).toEqual([8]);
    expect(plan.targets).toEqual([6, 7]);
  });

  it("uma rejeição genérica refaz todos os itens do pacote", () => {
    const current = [video(1, "V1"), video(2, "V2"), video(3, "V3")];
    const plan = resolveRevisionTargets("Não gostei, refaz.", current);

    expect(plan.preserved).toEqual([]);
    expect(plan.targets).toEqual([1, 2, 3]);
  });

  it("registra e recupera a aprovação final do pacote", () => {
    const videos = [video(1, "V1"), video(2, "V2")];
    const marker = makePackageApprovalMarker({ videos, sourceMessageId: "m2", approvedAt: "2026-09-27T18:00:00.000Z" });
    const parsed = parsePackageApprovalMarker(marker);

    expect(parsed?.sourceMessageId).toBe("m2");
    expect(parsed?.videos).toEqual(videos);

    const latest = latestPackageApproval([
      { role: "system", conteudo: marker, ordem: 4 },
    ]);
    expect(latest?.approval?.videos).toEqual(videos);
  });
});
