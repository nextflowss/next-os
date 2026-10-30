export class WhatsAppUazapiError extends Error {
  constructor(public status: number, message: string, public code: string) {
    super(message);
  }
}

export function waText(value: unknown, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

export function normalizeWhatsAppPhone(value: unknown) {
  const digits = waText(value, 120).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function whatsappPhoneIdentity(value: unknown) {
  const phone = normalizeWhatsAppPhone(value);
  if (!phone) return "";

  // O WhatsApp/Uazapi ainda pode representar celulares brasileiros antigos
  // sem o 9 adicional (55 + DDD + 8 dígitos). Para autorização, tratamos
  // essa forma como a mesma identidade do número móvel atual. Não alteramos
  // o número usado para responder ao chat; apenas a comparação de identidade.
  if (/^55\d{10}$/.test(phone)) {
    const subscriber = phone.slice(4);
    if (/^[6-9]\d{7}$/.test(subscriber)) {
      return `${phone.slice(0, 4)}9${subscriber}`;
    }
  }

  return phone;
}

export function whatsappPhonesEquivalent(left: unknown, right: unknown) {
  const normalizedLeft = normalizeWhatsAppPhone(left);
  const normalizedRight = normalizeWhatsAppPhone(right);
  if (!normalizedLeft || !normalizedRight) return false;
  if (normalizedLeft === normalizedRight) return true;
  return whatsappPhoneIdentity(normalizedLeft) === whatsappPhoneIdentity(normalizedRight);
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function aesKey(secret: string, usages: KeyUsage[]) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, usages);
}

export async function encryptWhatsAppToken(value: string, secret: string) {
  if (!value || !secret) {
    throw new WhatsAppUazapiError(503, "A criptografia do WhatsApp não está configurada.", "WHATSAPP_ENCRYPTION_NOT_CONFIGURED");
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(secret, ["encrypt"]);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return { ciphertext: bytesToBase64(new Uint8Array(encrypted)), iv: bytesToBase64(iv) };
}

export async function decryptWhatsAppToken(ciphertext: string, iv: string, secret: string) {
  if (!ciphertext || !iv || !secret) {
    throw new WhatsAppUazapiError(503, "A credencial do WhatsApp não está disponível.", "WHATSAPP_TOKEN_UNAVAILABLE");
  }
  try {
    const key = await aesKey(secret, ["decrypt"]);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(iv) }, key, base64ToBytes(ciphertext));
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new WhatsAppUazapiError(503, "A credencial do WhatsApp não pôde ser validada.", "WHATSAPP_TOKEN_DECRYPT_FAILED");
  }
}

export function whatsappEncryptionSecret(envGet: (name: string) => string | undefined) {
  return waText(envGet("NEXTOS_WHATSAPP_TOKEN_KEY"), 5000);
}

export function uazapiBaseUrl(envGet: (name: string) => string | undefined) {
  return waText(envGet("NEXTOS_UAZAPI_BASE_URL"), 1000).replace(/\/+$/, "");
}

export function uazapiAdminToken(envGet: (name: string) => string | undefined) {
  return waText(envGet("NEXTOS_UAZAPI_ADMIN_TOKEN"), 5000);
}

export function legacyUazapiInstanceToken(envGet: (name: string) => string | undefined) {
  return waText(envGet("NEXTOS_UAZAPI_INSTANCE_TOKEN"), 5000);
}

export async function uazapiJson(
  fetchImpl: typeof fetch,
  url: string,
  options: RequestInit & { token?: string; adminToken?: string } = {},
) {
  const headers = new Headers(options.headers || {});
  headers.set("content-type", "application/json");
  if (options.token) headers.set("token", options.token);
  if (options.adminToken) headers.set("admintoken", options.adminToken);
  const response = await fetchImpl(url, {
    ...options,
    headers,
    signal: options.signal || AbortSignal.timeout(15_000),
  });
  const payload = await response.json().catch(() => ({})) as Record<string, any>;
  if (!response.ok) {
    const providerMessage = waText(payload?.error || payload?.message, 240);
    if (response.status === 429) {
      throw new WhatsAppUazapiError(429, "O servidor de WhatsApp atingiu o limite momentâneo. Tente novamente em instantes.", "UAZAPI_RATE_LIMITED");
    }
    throw new WhatsAppUazapiError(
      502,
      providerMessage ? `A Uazapi recusou a operação: ${providerMessage}` : "A Uazapi não confirmou a operação.",
      "UAZAPI_REQUEST_FAILED",
    );
  }
  return payload;
}

export async function activeWhatsAppConnection(entities: any, empresaId: string) {
  const rows = await entities.WhatsAppConnection.filter({ empresa_id: empresaId, arquivado: false }, "-updated_date", 20).catch(() => []);
  return (Array.isArray(rows) ? rows : []).find((row: any) => row?.primary !== false && row?.status !== "revoked") || null;
}

export async function decryptConnectionToken(connection: any, envGet: (name: string) => string | undefined) {
  const secret = whatsappEncryptionSecret(envGet);
  return decryptWhatsAppToken(
    waText(connection?.token_ciphertext, 7000),
    waText(connection?.token_iv, 1000),
    secret,
  );
}

export function connectionPublicView(connection: any) {
  if (!connection) return null;
  const phone = normalizeWhatsAppPhone(connection.numero_conectado);
  return {
    id: waText(connection.id, 120),
    provider: "uazapi",
    instanceName: waText(connection.instance_name, 200),
    status: waText(connection.status, 40) || "pending",
    connected: waText(connection.status, 40) === "connected",
    numberLast4: phone.slice(-4),
    connectedAt: waText(connection.connected_at, 100),
    lastCheckedAt: waText(connection.last_checked_at, 100),
    error: waText(connection.last_error, 500),
    agentEnabled: connection.agente_habilitado !== false,
    notificationsEnabled: connection.notificacoes_habilitadas !== false,
  };
}

export function buildInstanceName(empresaId: string) {
  const safe = empresaId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(-18) || crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  return `nextos-${safe}`;
}

function scalarText(value: unknown, max = 200000) {
  if (typeof value === "string" || typeof value === "number") return waText(value, max);
  return "";
}

function nestedScalar(value: unknown, preferredKeys: string[], depth = 0): string {
  if (depth > 4 || value === null || value === undefined) return "";
  const direct = scalarText(value);
  if (direct) return direct;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = nestedScalar(item, preferredKeys, depth + 1);
      if (found) return found;
    }
    return "";
  }
  if (typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  for (const key of preferredKeys) {
    if (key in record) {
      const found = nestedScalar(record[key], preferredKeys, depth + 1);
      if (found) return found;
    }
  }
  for (const [key, nested] of Object.entries(record)) {
    if (/token|secret|admin/i.test(key)) continue;
    const found = nestedScalar(nested, preferredKeys, depth + 1);
    if (found) return found;
  }
  return "";
}

export function connectPayloadView(payload: Record<string, any>) {
  const instance = payload?.instance && typeof payload.instance === "object" ? payload.instance : {};
  const data = payload?.data && typeof payload.data === "object" ? payload.data : {};
  const qr = nestedScalar(
    {
      qrcode: payload?.qrcode,
      qrCode: payload?.qrCode,
      qr: payload?.qr,
      base64: payload?.base64,
      image: payload?.image,
      instance: {
        qrcode: instance?.qrcode,
        qrCode: instance?.qrCode,
        qr: instance?.qr,
        base64: instance?.base64,
        image: instance?.image,
      },
      data: {
        qrcode: data?.qrcode,
        qrCode: data?.qrCode,
        qr: data?.qr,
        base64: data?.base64,
        image: data?.image,
      },
    },
    ["qrcode", "qrCode", "qr_code", "qr", "base64", "image", "value", "data", "url"],
  );
  const pairingCode = nestedScalar(
    {
      paircode: payload?.paircode,
      pairingCode: payload?.pairingCode,
      pairing_code: payload?.pairing_code,
      instance: {
        paircode: instance?.paircode,
        pairingCode: instance?.pairingCode,
        pairing_code: instance?.pairing_code,
      },
      data: {
        paircode: data?.paircode,
        pairingCode: data?.pairingCode,
        pairing_code: data?.pairing_code,
      },
    },
    ["paircode", "pairingCode", "pairing_code", "pair_code", "code", "value"],
    0,
  );
  const rawStatus = typeof instance?.status === "string"
    ? instance.status
    : typeof payload?.status === "string"
      ? payload.status
      : typeof data?.status === "string"
        ? data.status
        : typeof payload?.response === "string"
          ? payload.response
          : "";
  return {
    qrCode: qr,
    pairingCode,
    requestId: waText(payload?.request_id || payload?.requestId || instance?.request_id || data?.request_id, 200),
    status: waText(rawStatus, 80).toLowerCase(),
  };
}
