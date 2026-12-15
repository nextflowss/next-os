// Configuration only. The service's role and credential checks still run before any work.
const socket = '/run/nextos/postgres';

export function nativeWorkerDbConfig(value, role) {
  const invalid = () => Error('WORKER_DATABASE_INVALID');
  let url, username, password;
  try {
    url = new URL(value);
    username = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    throw invalid();
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      username !== role || !password || url.hash || value.includes('#')) throw invalid();
  const isCandidateDatabase = /^\/nextos_[a-z0-9_]{3,60}$/.test(url.pathname);

  if (!url.search && !value.includes('?') && isCandidateDatabase) {
    return { connectionString: value }; // Existing local QA; never use for Compose.
  }
  const options = [...url.searchParams];
  if (!url.port && (url.pathname === '/nextos' || isCandidateDatabase) &&
      options.length === 1 && options[0][0] === 'host' && options[0][1] === socket) {
    // Pass explicit fields rather than forwarding connection-string options to pg.
    return { host: socket, port: 5432, user: username, password, database: url.pathname.slice(1), ssl: false };
  }
  throw invalid();
}
