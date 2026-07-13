import { ServiceError } from "@/services/core/service-error";

export function commandSuccess(data) {
  return { success: true, data, error: null };
}

export function commandFailure(error, context) {
  const normalizedError = error instanceof ServiceError
    ? error
    : new ServiceError({
        code: "BASE44_ERROR",
        message: error instanceof Error ? error.message : String(error),
        entity: context.entity,
        operation: context.operation,
        cause: error,
      });

  return {
    success: false,
    data: null,
    error: {
      code: normalizedError.code,
      message: normalizedError.message,
      context: {
        command: context.command,
        entity: normalizedError.entity,
        operation: normalizedError.operation,
      },
      cause: normalizedError,
    },
  };
}

export function unwrapCommandResult(result) {
  if (result.success) return result.data;
  if (result.error?.cause instanceof Error) throw result.error.cause;

  throw new Error(result.error?.message || "Falha ao executar comando.");
}
