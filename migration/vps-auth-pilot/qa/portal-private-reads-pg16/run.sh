#!/usr/bin/env bash
# QA-only: exact source snapshot, fresh PG16 single-user database, no listener.
set -Eeuo pipefail
umask 077
[[ $# -eq 2 ]] || { echo "usage: $0 <local-nextos-git-checkout> <pg16-bin-dir>" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
repo=$(realpath -- "$1")
pbin=$(realpath -- "$2")
"$pbin/postgres" --version | grep -Eq '^postgres \(PostgreSQL\) 16\.'
ref=312f18964fb23bf082c4cf60dd15d48e6fc588cb
git -C "$repo" cat-file -e "$ref^{commit}"
qa=$(mktemp -d /dev/shm/nextos-portal-parity.XXXXXX)
cleanup() {
  [[ "$qa" =~ ^/dev/shm/nextos-portal-parity\.[A-Za-z0-9]+$ ]] || return 1
  local resolved; resolved=$(realpath -- "$qa") || return
  [[ "$resolved" = "$qa" ]] && rm -rf -- "$qa"
}
trap cleanup EXIT
git -C "$repo" archive "$ref" migration/vps-auth-pilot base44/shared | tar -x -f - -C "$qa"
cp -- "$here/portal-private-reads-pg16-qa.mjs" "$qa/migration/vps-auth-pilot/"
cp -- "$here/../../native-portal-pdf-staging.mjs" "$here/../../native-portal-pdf-staging.sql" "$qa/migration/vps-auth-pilot/"
cp -- "$here/pg16-single-fixture.py" "$qa/"
export NEXTOS_QA_DIR="$qa" NEXTOS_QA_PG_BIN="$pbin" TMPDIR="$qa"
"$pbin/initdb" -D "$qa/db" -A trust --no-locale -U agent > "$qa/init.log" 2>&1
node --test "$qa/migration/vps-auth-pilot/portal-postgres.test.mjs" "$qa/migration/vps-auth-pilot/portal-client-versions.test.mjs" "$qa/migration/vps-auth-pilot/native-private-portal-pdf.test.mjs"
node "$qa/migration/vps-auth-pilot/portal-private-reads-pg16-qa.mjs"
node --test "$here/../../nextos-portal-reconciliation-preflight.test.mjs" "$here/../../roteiro-attachment-preview.test.mjs"
