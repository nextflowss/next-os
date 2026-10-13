export class ServiceError extends Error {
  constructor({ code, message, entity, operation, cause }) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
    this.entity = entity;
    this.operation = operation;
    this.cause = cause;
  }
}

export function createBase44ServiceError(error, { entity, operation }) {
  if (error instanceof ServiceError) return error;

  // Preserve the backend diagnosis; wrapping a 403/409 as a status-less
  // network error caused inappropriate retries and hid actionable failures.
  const payload = error?.response?.data || error?.data || {};
  const status = Number(error?.status ?? error?.response?.status ?? payload.status);
  return Object.assign(new ServiceError({
    code: payload.code || error?.code || "BASE44_ERROR",
    message: payload.error || (error instanceof Error ? error.message : String(error)),
    entity,
    operation,
    cause: error,
  }), {
    ...(Number.isFinite(status) ? { status } : {}),
    retryHandled: error?.retryHandled === true,
    details: error?.details ?? payload.details,
  });
}
