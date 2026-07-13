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

  return new ServiceError({
    code: "BASE44_ERROR",
    message: error instanceof Error ? error.message : String(error),
    entity,
    operation,
    cause: error,
  });
}
