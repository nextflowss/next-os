import { describe, expect, it } from "vitest";
import { safeErrorLog } from "./safe-error";

describe("safeErrorLog", () => {
  it("keeps controlled diagnostics and drops request internals", () => {
    const output = safeErrorLog({
      message: "Bearer private-token",
      code: "UPSTREAM_FAILED",
      status: 503,
      request_id: "request-1",
      config: { headers: { authorization: "Bearer private-token" } },
      response: { data: { secret: "private-token" } },
    }, "Servico temporariamente indisponivel.");

    expect(output).toEqual({
      message: "Servico temporariamente indisponivel.",
      code: "UPSTREAM_FAILED",
      status: "503",
      request_id: "request-1",
    });
    expect(JSON.stringify(output)).not.toContain("private-token");
  });
});
