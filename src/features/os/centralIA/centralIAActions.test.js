import { describe, expect, it } from "vitest";
import { executeAction, isDestructiveAction, parseActionBlocks } from "./centralIAActions";

describe("Central IA destructive action boundary", () => {
  it("moves a delete disguised as immediate action to human confirmation", () => {
    const parsed = parseActionBlocks('Antes\n%%ACTION%% {"operation":"delete","entity":"Cliente","id":"client-1"} %%END_ACTION%%');
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
    expect(parsed.confirms[0].confirmMessage).toContain("Cliente");
  });

  it("also treats cancellation by update as destructive", () => {
    const action = { operation: "update", entity: "CicloMensal", id: "cycle-1", data: { status_do_ciclo: "cancelado" } };
    expect(isDestructiveAction(action)).toBe(true);
    const parsed = parseActionBlocks(`%%ACTION%% ${JSON.stringify(action)} %%END_ACTION%%`);
    expect(parsed.actions).toEqual([]);
    expect(parsed.confirms).toHaveLength(1);
    expect(isDestructiveAction({ operation: "update", entity: "Contrato", data: { status_contrato: "encerrado" } })).toBe(true);
    expect(isDestructiveAction({ operation: "update", entity: "Cliente", data: { arquivado: true } })).toBe(true);
  });

  it("blocks direct execution without a human confirmation flag", async () => {
    await expect(executeAction({ operation: "delete", entity: "Cliente", id: "client-1" }))
      .rejects.toMatchObject({ code: "HUMAN_CONFIRMATION_REQUIRED" });
  });

  it("keeps non-destructive creates eligible for immediate execution", () => {
    const parsed = parseActionBlocks('%%ACTION%% {"operation":"create","entity":"Cliente","data":{"nome":"Lead"}} %%END_ACTION%%');
    expect(parsed.actions).toHaveLength(1);
    expect(parsed.confirms).toEqual([]);
  });
});
