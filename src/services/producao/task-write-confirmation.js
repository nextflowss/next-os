function listEqual(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right)) return false;
  const normalize = (values) => [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))].sort();
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

export function matchesSavedTaskPatch(task, patch = {}) {
  if (!task?.id || !patch || typeof patch !== "object") return false;
  const entries = Object.entries(patch).filter(([field]) => field !== "responsavel"
    || !Object.prototype.hasOwnProperty.call(patch, "responsavel_id"));
  if (!entries.length) return false;
  return entries.every(([field, expected]) => {
    const actual = task[field];
    if (Array.isArray(expected)) return listEqual(actual, expected);
    if (typeof expected === "boolean") return actual === expected;
    if (typeof expected === "number") return Number(actual) === expected;
    return String(actual ?? "").trim() === String(expected ?? "").trim();
  });
}

export function mayHaveCommittedTaskWrite(error) {
  const status = Number(error?.status ?? error?.response?.status ?? 0);
  if (status >= 400 && status < 500 && ![408, 429].includes(status)) return false;
  const code = String(error?.code || error?.response?.data?.code || "").toUpperCase();
  const message = String(error?.message || "").toLowerCase();
  return status === 0 || status === 408 || status === 429 || status >= 500
    || ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"].includes(code)
    || /network|fetch|timeout|conex|rede|abort/.test(message);
}

/**
 * Se o Safari perdeu somente a RESPOSTA, uma nova leitura confirma a gravacao.
 * Se tambem perdeu a rede, nao presume que houve commit nem desfaz outro dado.
 */
export async function confirmTaskWrite(taskId, patch, getRecord) {
  if (!taskId || typeof getRecord !== "function") return { status: "unavailable", task: null };
  try {
    const task = await getRecord(taskId);
    return { status: matchesSavedTaskPatch(task, patch) ? "confirmed" : "not_confirmed", task };
  } catch {
    return { status: "unavailable", task: null };
  }
}
