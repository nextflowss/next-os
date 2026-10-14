// Limite por requisição, sem cache de dados, usuários ou empresas.
export function createAuthorizedReadLimiter(limit = 3) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function read<T>(operation: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      return await operation();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

export function authorizedReadFailure(error: any) {
  const upstreamStatus = Number(error?.response?.status ?? error?.status ?? error?.data?.status ?? 0);
  if (upstreamStatus === 429) return { status: 429, code: "DATA_READ_RATE_LIMITED", message: "Muitas consultas simultâneas. Aguarde alguns instantes e tente novamente." };
  if ([408, 504].includes(upstreamStatus)) return { status: 504, code: "DATA_READ_TIMEOUT", message: "A consulta demorou mais que o esperado. Tente novamente." };
  if (upstreamStatus >= 500 || error?.name === "TypeError") return { status: 503, code: "DATA_READ_UNAVAILABLE", message: "A consulta está temporariamente indisponível. Tente novamente." };
  return null;
}