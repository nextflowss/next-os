// A dialog owns one unresolved native project write; the server deduplicates
// only when command ID, operation, and content are all identical.
export function createProjectSaveAttempt(getScope, makeId = () => globalThis.crypto.randomUUID()) {
  const initialScope = getScope();
  let pending = null;
  let busy = false;
  let confirmed = false;

  return {
    canSubmit: () => !busy && !confirmed,
    isBusy: () => busy,
    needsConfirmation: () => pending !== null && !busy,
    async submit(action, options, send) {
      if (busy || confirmed) return null;
      if (!initialScope || getScope() !== initialScope) {
        throw Object.assign(new Error("A empresa ou a sessão mudou. Reabra o projeto antes de salvar."), {
          code: "PROJECT_SAVE_SCOPE_CHANGED", status: 403,
        });
      }
      const replay = pending !== null;
      const command = pending ?? {
        action,
        options: { ...options, data: { ...options.data }, commandId: makeId() },
      };
      busy = true;
      try {
        const record = await send(command.action, command.options);
        pending = null;
        confirmed = true;
        return record;
      } catch (error) {
        const status = Number(error?.status ?? error?.response?.status ?? 0);
        const rejected = status >= 400 && status < 500 && status !== 408 && status !== 429;
        // A later authentication/permission error cannot prove that a
        // previous response-lost attempt did not commit.
        pending = replay || !rejected ? command : null;
        throw error;
      } finally {
        busy = false;
      }
    },
  };
}
