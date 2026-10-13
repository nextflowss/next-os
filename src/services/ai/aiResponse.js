const DEFAULT_FUNCTION_ERROR = "Não foi possível concluir a solicitação.";

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(value, key) {
  return isRecord(value) && Object.prototype.hasOwnProperty.call(value, key);
}

function findErrorPayload(value) {
  const candidates = [
    value?.response?.data,
    value?.data,
    value,
  ];

  return candidates.find((candidate) => (
    isRecord(candidate)
    && (typeof candidate.error === "string" || typeof candidate.message === "string")
  ));
}

export class Base44FunctionError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, code?: string, details?: unknown }} [options]
   */
  constructor(message, { status, code, details } = {}) {
    super(message || DEFAULT_FUNCTION_ERROR);
    this.name = "Base44FunctionError";
    this.status = Number.isFinite(Number(status)) ? Number(status) : undefined;
    this.code = typeof code === "string" && code ? code : "BASE44_FUNCTION_ERROR";
    this.details = details;
    this.retryHandled = false;
  }
}

export function normalizeBase44FunctionError(error) {
  if (error instanceof Base44FunctionError) return error;

  const payload = findErrorPayload(error);
  const message = typeof payload?.error === "string"
    ? payload.error
    : typeof payload?.message === "string"
      ? payload.message
      : error instanceof Error && error.message
        ? error.message
        : DEFAULT_FUNCTION_ERROR;
  const status = error?.response?.status ?? error?.status ?? payload?.status;
  const code = payload?.code ?? error?.code ?? "BASE44_FUNCTION_ERROR";
  const details = payload?.details ?? error?.details;

  return new Base44FunctionError(message, { status, code, details });
}

function throwIfFunctionError(value) {
  if (!isRecord(value) || typeof value.error !== "string") return;
  throw new Base44FunctionError(value.error, {
    status: value.status,
    code: value.code,
    details: value.details,
  });
}

/**
 * Remove os envelopes do Axios/Base44 e os wrappers emitidos pelas Functions.
 * Mantém objetos de negócio intactos quando eles não são um wrapper conhecido.
 */
export function unwrapBase44FunctionResponse(response) {
  let current = response;

  for (let depth = 0; depth < 4; depth += 1) {
    throwIfFunctionError(current);

    if (typeof current?.content === "string" && Array.isArray(current?.actions)) {
      break;
    }

    if (hasOwn(current, "content")) {
      current = current.content;
      continue;
    }

    if (hasOwn(current, "data")) {
      current = current.data;
      continue;
    }

    break;
  }

  throwIfFunctionError(current);
  return current;
}

function unwrapRecognizedContentObject(value) {
  if (!isRecord(value)) return { matched: false, value };

  if (typeof value.content === "string") {
    return { matched: true, value: value.content };
  }

  if (isRecord(value.data) && typeof value.data.content === "string") {
    return { matched: true, value: value.data.content };
  }

  return { matched: false, value };
}

function parseLegacyContentWrapper(value) {
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;

  try {
    const parsed = JSON.parse(trimmed);
    if (!isRecord(parsed)) return null;

    const keys = Object.keys(parsed);
    if (keys.length === 1 && keys[0] === "content" && typeof parsed.content === "string") {
      return parsed.content;
    }

    if (
      keys.length === 1
      && keys[0] === "data"
      && isRecord(parsed.data)
      && Object.keys(parsed.data).length === 1
      && typeof parsed.data.content === "string"
    ) {
      return parsed.data.content;
    }
  } catch {
    // JSON comum, inválido ou solicitado pelo usuário permanece como texto original.
  }

  return null;
}

/**
 * Normaliza somente wrappers reconhecidos. Markdown, HTML textual e JSON comum
 * permanecem inalterados para renderização segura no consumidor.
 */
export function normalizeAIContent(value) {
  if (typeof value === "string") {
    return parseLegacyContentWrapper(value) ?? value;
  }

  const unwrapped = unwrapRecognizedContentObject(value);
  return unwrapped.matched ? unwrapped.value : value;
}