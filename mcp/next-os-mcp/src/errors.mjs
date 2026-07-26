export class NextOsMcpError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** @param {unknown} error */
export function toSafeError(error) {
  if (error instanceof NextOsMcpError) {
    return { code: error.code, message: error.message };
  }

  return { code: "INTERNAL_ERROR", message: "Não foi possível concluir a consulta." };
}
