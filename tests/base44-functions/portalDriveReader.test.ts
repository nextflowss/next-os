import assert from "node:assert/strict";
import { ensureDrivePortalContentReader } from "../../base44/shared/portal-drive-reader.ts";

const reader = { id: "anyone", type: "anyone", role: "reader", allowFileDiscovery: false };
function fixture(pages: Array<{ body?: unknown; status?: number; }>) {
  const calls: Array<{ method: string; url: URL; body: unknown }> = [];
  const run = () => ensureDrivePortalContentReader("fixture-folder", "fixture", async (input, init) => {
    calls.push({ method: init?.method ?? "GET", url: new URL(String(input)), body: init?.body ? JSON.parse(String(init.body)) : null });
    const response = pages[calls.length - 1];
    assert.ok(response, "unexpected Drive request");
    return Response.json(response.body ?? {}, { status: response.status ?? 200 });
  });
  return { calls, run };
}

Deno.test("existing reader on a later page is recognized without mutation", async () => {
  const { calls, run } = fixture([
    { body: { permissions: [], nextPageToken: "next" } }, { body: { permissions: [reader] } },
  ]);
  assert.equal(await run(), true);
  assert.deepEqual(calls.map((c) => c.method), ["GET", "GET"]);
  assert.equal(calls[1].url.searchParams.get("pageToken"), "next");
  assert.match(calls[0].url.searchParams.get("fields") ?? "", /view/);
});

Deno.test("limited views and inherited writers are left unchanged", async () => {
  for (const permission of [
    { ...reader, view: "metadata" },
    { ...reader, role: "writer", permissionDetails: [{ inherited: true }] },
  ]) {
    const { calls, run } = fixture([{ body: { permissions: [permission] } }]);
    assert.equal(await run(), false);
    assert.deepEqual(calls.map((c) => c.method), ["GET"]);
  }
});

Deno.test("failed, malformed or cyclic pagination never leads to a write", async () => {
  for (const response of [{ status: 503 }, { body: {} }, { body: { permissions: [], nextPageToken: "next" } }]) {
    const { calls, run } = fixture([{ body: { permissions: [], nextPageToken: "next" } }, response]);
    assert.equal(await run(), false);
    assert.deepEqual(calls.map((c) => c.method), ["GET", "GET"]);
  }
});

Deno.test("an eligible folder without a share is written once and then verified", async () => {
  const { calls, run } = fixture([
    { body: { permissions: [] } }, { status: 200 }, { body: { permissions: [reader] } },
  ]);
  assert.equal(await run(), true);
  assert.deepEqual(calls.map((c) => c.method), ["GET", "POST", "GET"]);
  assert.deepEqual(calls[1].body, { type: "anyone", role: "reader", allowFileDiscovery: false });
});

Deno.test("a successful write followed by a metadata-only result is not access confirmation", async () => {
  const { calls, run } = fixture([
    { body: { permissions: [{ ...reader, allowFileDiscovery: true }] } }, { status: 200 },
    { body: { permissions: [{ ...reader, view: "metadata" }] } },
  ]);
  assert.equal(await run(), false);
  assert.deepEqual(calls.map((c) => c.method), ["GET", "PATCH", "GET"]);
  assert.deepEqual(calls[1].body, { role: "reader", allowFileDiscovery: false });
});
