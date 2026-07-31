import { describe, expect, it } from "vitest";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { cycleCascadeInvalidationKeys } from "./cycle-cascade.cache";

describe("cycleCascadeInvalidationKeys", () => {
  it("invalida ciclos, tarefas, peÃ§as, Hoje e consumidores da VisÃ£o Geral", () => {
    expect(cycleCascadeInvalidationKeys("cycle_cascade_archive")).toEqual([
      nextOsKeys.ciclos(), nextOsKeys.tarefas(), nextOsKeys.pecas(), ["hoje-data"],
    ]);
  });

  it("inclui somente os preservados modificados no purge", () => {
    expect(cycleCascadeInvalidationKeys("cycle_cascade_purge")).toEqual([
      nextOsKeys.ciclos(), nextOsKeys.tarefas(), nextOsKeys.pecas(), ["hoje-data"],
      nextOsKeys.financeiro(), nextOsKeys.conversasRoot(),
    ]);
  });
});
