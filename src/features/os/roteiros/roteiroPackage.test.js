import { describe, expect, it } from "vitest";
import {
  latestPackageApproval,
  makePackageApprovalMarker,
  mergeRoteiroPackage,
  planPortalScriptRevision,
  portalScriptRevisionPrompt,
  latestPortalScriptComment,
  parsePackageApprovalMarker,
  parseRevisionActions,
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

  it("não confunde 'não gostei do V3' com aprovação do V3", () => {
    const current = [video(1, "V1"), video(2, "V2"), video(3, "V3"), video(4, "V4")];
    const plan = resolveRevisionTargets("Só não gostei do V3. Muda pra mim pra outro.", current);

    expect(plan.preserved).toEqual([]);
    expect(plan.replacements).toEqual([3]);
    expect(plan.targets).toEqual([3]);
  });

  it("distingue trocar de atualizar no mesmo comando", () => {
    const current = [video(1, "V1"), video(2, "V2"), video(3, "V3"), video(4, "V4")];
    const parsed = parseRevisionActions("Troca V2 e V3 e atualiza V1 e V4.", current);
    const plan = resolveRevisionTargets("Troca V2 e V3 e atualiza V1 e V4.", current);

    expect(parsed.actions).toEqual({ 1: "update", 2: "replace", 3: "replace", 4: "update" });
    expect(plan.replacements).toEqual([2, 3]);
    expect(plan.updates).toEqual([1, 4]);
    expect(plan.targets).toEqual([2, 3, 1, 4]);
  });

  it("preserva aprovados e aplica ação aos outros sem falso positivo de negação", () => {
    const current = [video(1, "V1"), video(2, "V2"), video(3, "V3"), video(4, "V4")];
    const plan = resolveRevisionTargets("Gostei do V1 e V4. Troca os outros.", current);

    expect(plan.preserved).toEqual([1, 4]);
    expect(plan.replacements).toEqual([2, 3]);
    expect(plan.targets).toEqual([2, 3]);
  });

  it("uma rejeição genérica refaz todos os itens do pacote", () => {
    const current = [video(1, "V1"), video(2, "V2"), video(3, "V3")];
    const plan = resolveRevisionTargets("Não gostei, refaz.", current);

    expect(plan.preserved).toEqual([]);
    expect(plan.targets).toEqual([1, 2, 3]);
  });

  it("interpreta o ajuste do portal somente no V2 e preserva os demais", () => {
    const scripts = [video(1, "V1 aprovado"), video(2, "V2 antigo"), video(3, "V3 aprovado")];
    const stored = "[2026-10-07 10:00] Alterar todos\\n[2026-10-08 11:12] Mudar somente o gancho do vídeo 2";
    expect(latestPortalScriptComment(stored)).toBe("Mudar somente o gancho do vídeo 2");
    const plan = planPortalScriptRevision(stored, scripts);
    expect(plan.targets).toEqual([2]);
    expect(plan.preserved).toEqual([1, 3]);
    expect(plan.partial).toBe(true);
    expect(portalScriptRevisionPrompt(plan)).toContain("Altere somente: V2");
  });

  it("preserva explicitamente vídeos aprovados e não cria alvo sem pedido", () => {
    const scripts = [video(1, "V1"), video(2, "V2"), video(3, "V3")];
    const plan = planPortalScriptRevision("Gostei do V1, altere só o V3", scripts);
    expect(plan.targets).toEqual([3]);
    expect(plan.preserved).toEqual([1, 2]);
    const colloquial = planPortalScriptRevision("O V1 tá bom, ajusta só o V2", scripts);
    expect(colloquial.targets).toEqual([2]);
    expect(colloquial.preserved).toEqual([1, 3]);
    const remainder = planPortalScriptRevision("Mantenha V1 e atualize os outros", scripts);
    expect(remainder.targets).toEqual([2, 3]);
    const whole = planPortalScriptRevision("Deixe os roteiros mais naturais.", scripts);
    expect(whole.targets).toEqual([1, 2, 3]);
    expect(whole.preserved).toEqual([]);
    expect(whole.partial).toBe(false);
  });

  it("mantém as versões não solicitadas mesmo quando a IA modifica todos os vídeos", () => {
    const scripts = [video(1, "V1"), video(2, "V2"), video(3, "V3")];
    const plan = planPortalScriptRevision("Refaz só o vídeo 2", scripts);
    const incoming = [video(1, "V1 adulterado"), video(2, "V2 revisado"), video(3, "V3 adulterado")];
    const merged = mergeRoteiroPackage(scripts, incoming, plan.targets);
    expect(merged.map((item) => item.titulo)).toEqual(["V1", "V2 revisado", "V3"]);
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
