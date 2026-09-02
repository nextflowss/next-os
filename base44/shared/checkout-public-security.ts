export class PublicCheckoutSecurityError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

function compact(value: unknown, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

export function requireAllowedOrigin(request: Request, configuredOrigin: string) {
  const expected = compact(configuredOrigin, 500).replace(/\/$/, "");
  const origin = compact(request.headers.get("origin"), 500).replace(/\/$/, "");
  if (!expected || !origin || origin !== expected) {
    throw new PublicCheckoutSecurityError(403, "Origem da solicitação não autorizada.", "CHECKOUT_ORIGIN_FORBIDDEN");
  }
  return origin;
}

function forwardedAddress(request: Request) {
  const forwarded = compact(request.headers.get("x-forwarded-for"), 500).split(",")[0]?.trim();
  return forwarded
    || compact(request.headers.get("cf-connecting-ip"), 100)
    || compact(request.headers.get("x-real-ip"), 100)
    || "unavailable";
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256(value: string) {
  const input = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return bytesToHex(new Uint8Array(digest));
}

export async function requestFingerprint(request: Request, actorId = "") {
  const address = forwardedAddress(request);
  const userAgent = compact(request.headers.get("user-agent"), 500);
  const actor = compact(actorId, 200) || "anonymous";
  return sha256(`nextos-checkout-v1|${actor}|${address}|${userAgent}`);
}

export function createActivationToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function normalizeActivationToken(value: unknown) {
  const token = compact(value, 128);
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    throw new PublicCheckoutSecurityError(400, "Credencial de ativação inválida.", "INVALID_ACTIVATION_TOKEN");
  }
  return token.toLowerCase();
}

export function safeEqual(left: string, right: string) {
  const a = compact(left, 256);
  const b = compact(right, 256);
  if (!a || a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

function timestamp(record: any) {
  const value = Date.parse(String(record?.criado_em || record?.created_date || ""));
  return Number.isFinite(value) ? value : 0;
}

export function countRecentAttempts(records: unknown, nowMs: number, windowMs: number) {
  if (!Array.isArray(records)) return 0;
  const cutoff = nowMs - windowMs;
  return records.filter((record) => timestamp(record) >= cutoff).length;
}

export function enforceCheckoutRateLimit(input: {
  fingerprintAttempts: unknown;
  emailAttempts: unknown;
  nowMs?: number;
  windowMs?: number;
  maxFingerprintAttempts?: number;
  maxEmailAttempts?: number;
}) {
  const nowMs = input.nowMs ?? Date.now();
  const windowMs = input.windowMs ?? 10 * 60 * 1000;
  const fingerprintCount = countRecentAttempts(input.fingerprintAttempts, nowMs, windowMs);
  const emailCount = countRecentAttempts(input.emailAttempts, nowMs, windowMs);
  if (fingerprintCount >= (input.maxFingerprintAttempts ?? 5) || emailCount >= (input.maxEmailAttempts ?? 3)) {
    throw new PublicCheckoutSecurityError(
      429,
      "Muitas tentativas de checkout. Aguarde alguns minutos antes de tentar novamente.",
      "CHECKOUT_RATE_LIMITED",
    );
  }
}
