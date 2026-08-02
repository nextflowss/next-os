function scalar(value) {
  return typeof value === "string" || typeof value === "number" ? String(value).slice(0, 120) : "";
}

export function safeErrorLog(error, message = "A operacao falhou.") {
  const status = scalar(error?.status || error?.response?.status);
  const code = scalar(error?.code || error?.data?.code || error?.response?.data?.code);
  const requestId = scalar(
    error?.request_id || error?.requestId || error?.data?.request_id || error?.response?.data?.request_id,
  );
  return {
    message,
    ...(code ? { code } : {}),
    ...(status ? { status } : {}),
    ...(requestId ? { request_id: requestId } : {}),
  };
}
