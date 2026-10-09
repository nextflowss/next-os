import { describe, expect, it } from "vitest";
import { claimDriveAutoSetupAttempt } from "./driveAutoSetup";

describe("sincronização automática das pastas do entregável", () => {
  it("executa no máximo uma tentativa por ciclo mesmo após falha ou reabertura", () => {
    const attempts = new Set();
    const cycle = "cliente-1:cycle:ciclo-setembro:v8";
    expect(claimDriveAutoSetupAttempt(attempts, cycle)).toBe(true);
    // Falha no Google: a chave permanece registrada e não abre um loop.
    expect(claimDriveAutoSetupAttempt(attempts, cycle)).toBe(false);
    expect(claimDriveAutoSetupAttempt(attempts, cycle)).toBe(false);
    const other = "cliente-1:cycle:ciclo-outubro:v8";
    expect(claimDriveAutoSetupAttempt(attempts, other)).toBe(true);
    expect(claimDriveAutoSetupAttempt(attempts, cycle)).toBe(false);
  });

  it("ignora contexto vazio e permite contextos diferentes", () => {
    const attempts = new Set();
    expect(claimDriveAutoSetupAttempt(attempts, "")).toBe(false);
    expect(attempts.size).toBe(0);
    expect(claimDriveAutoSetupAttempt(attempts, "cliente-2:project:projeto-1:v8")).toBe(true);
  });
});
