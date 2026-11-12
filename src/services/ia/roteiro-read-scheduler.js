import { getCurrentAccessProfile } from "@/security/access-session";

const MAX_CONCURRENT_READS = 1;
const stateByProfile = new WeakMap();

function profileState(profile) {
  let state = stateByProfile.get(profile);
  if (!state) {
    state = { active: 0, queue: [], inFlight: new Map() };
    stateByProfile.set(profile, state);
  }
  return state;
}

function pump(state) {
  while (state.active < MAX_CONCURRENT_READS && state.queue.length) {
    const job = state.queue.shift();
    if (!job) return;
    state.active += 1;
    Promise.resolve()
      .then(job.operation)
      .then(job.resolve, job.reject)
      .finally(() => {
        state.active -= 1;
        if (state.inFlight.get(job.key) === job.promise) state.inFlight.delete(job.key);
        pump(state);
      });
  }
}

export default function scheduleRoteiroRead(keyParts, operation) {
  const profile = getCurrentAccessProfile();
  if (!profile || typeof profile !== "object") return Promise.resolve().then(operation);

  const state = profileState(profile);
  const key = JSON.stringify(keyParts);
  if (state.inFlight.has(key)) return state.inFlight.get(key);

  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  const job = {
    key,
    operation,
    promise,
    resolve: resolvePromise,
    reject: rejectPromise,
  };
  state.inFlight.set(key, promise);
  state.queue.push(job);
  pump(state);
  return promise;
}
