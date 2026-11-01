const encoder = new TextEncoder();

function safe(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

export function portalPinSecret(envGet = Deno.env.get) {
  return safe(envGet("NEXTOS_PORTAL_PIN_KEY") || envGet("NEXTOS_GOOGLE_TOKEN_KEY") || envGet("NEXT_GOOGLE_CLIENT_SECRET"), 5000);
}

export function validPortalPin(value) {
  return /^\d{4}$/.test(String(value || ""));
}

export function generatePortalPin() {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return String(1000 + (bytes[0] % 9000));
}

export async function hashPortalPin(pin, clientId, secret) {
  if (!validPortalPin(pin) || !clientId || !secret) throw new Error("PORTAL_PIN_HASH_INPUT_INVALID");
  return bytesToBase64Url(await hmac(secret, `pin:v1:${clientId}:${pin}`));
}

export async function verifyPortalPin(pin, clientId, expectedHash, secret) {
  if (!validPortalPin(pin) || !clientId || !expectedHash || !secret) return false;
  const actual = await hashPortalPin(pin, clientId, secret);
  const left = encoder.encode(actual);
  const right = encoder.encode(String(expectedHash));
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  return diff === 0;
}

export async function issuePortalSession({ token, clientId, cycleId, pinUpdatedAt, secret, ttlSeconds = 43200 }) {
  const payload = {
    v: 1,
    t: safe(token, 200),
    c: safe(clientId, 120),
    y: safe(cycleId, 120),
    p: safe(pinUpdatedAt, 80),
    e: Math.floor(Date.now() / 1000) + Math.max(300, Math.min(ttlSeconds, 604800)),
    n: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(12))),
  };
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = bytesToBase64Url(await hmac(secret, `session:v1:${encoded}`));
  return `${encoded}.${signature}`;
}

export async function issuePortalLoginHandle({ empresaId, clientId, pinUpdatedAt, secret, ttlSeconds = 15552000 }) {
  const payload = {
    v: 1,
    e: safe(empresaId, 120),
    c: safe(clientId, 120),
    p: safe(pinUpdatedAt, 80),
    x: Math.floor(Date.now() / 1000) + Math.max(86400, Math.min(ttlSeconds, 31536000)),
    n: bytesToBase64Url(crypto.getRandomValues(new Uint8Array(12))),
  };
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = bytesToBase64Url(await hmac(secret, `portal-login:v1:${encoded}`));
  return `${encoded}.${signature}`;
}

export async function verifyPortalLoginHandle(handle, secret) {
  const [encoded, signature, extra] = String(handle || "").split(".");
  if (!encoded || !signature || extra || !secret) return null;
  const expected = bytesToBase64Url(await hmac(secret, `portal-login:v1:${encoded}`));
  const left = encoder.encode(expected);
  const right = encoder.encode(signature);
  if (left.length !== right.length) return null;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  if (diff !== 0) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(encoded)));
    if (payload?.v !== 1 || Number(payload?.x || 0) <= Math.floor(Date.now() / 1000)) return null;
    return {
      empresaId: safe(payload?.e, 120),
      clientId: safe(payload?.c, 120),
      pinUpdatedAt: safe(payload?.p, 80),
    };
  } catch {
    return null;
  }
}

export async function verifyPortalSession(session, context, secret) {
  const [encoded, signature, extra] = String(session || "").split(".");
  if (!encoded || !signature || extra || !secret) return false;
  const expected = bytesToBase64Url(await hmac(secret, `session:v1:${encoded}`));
  const left = encoder.encode(expected);
  const right = encoder.encode(signature);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  if (diff !== 0) return false;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(encoded)));
    return payload?.v === 1
      && payload?.t === safe(context.token, 200)
      && payload?.c === safe(context.clientId, 120)
      && payload?.y === safe(context.cycleId, 120)
      && payload?.p === safe(context.pinUpdatedAt, 80)
      && Number(payload?.e || 0) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}
