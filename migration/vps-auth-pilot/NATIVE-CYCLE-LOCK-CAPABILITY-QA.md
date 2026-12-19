# Follow-up QA: nominal lock capability (not a deploy)
The exact 9ece8022 tree originally required broad row-lock permissions,
but the operating role cannot acquire the company FOR UPDATE lock and must
not be granted authority to edit company readiness, identity, session, or
memberships. Production is unchanged. Do not run this SQL there.
The DO guard only accepts databases named nextos_migration_cycle_qa_*.

The new schema holds one static, fixed-search-path SECURITY DEFINER owned by
a newly created NOLOGIN, NOINHERIT, unprivileged role with no members. The
existing runtime role receives EXECUTE, never role membership, auth/profile/
company UPDATE, or access to mutate the nominal gate. The owner may SELECT
specific columns and UPDATE only nullable fence columns constrained to NULL.
These columns are proof-of-option on disposable schemas, not a production
migration recommendation: ALTER TABLE locks and existing schema owners/
writers must be reviewed independently before any rollout. Role owner and
all privileges must be re-inspected on the actual deployment candidate.

A single SELECT binds a valid canonical staff session and credential version
to company, admin membership/profile, client, cycle and enabled exact gate.
It locks those rows NOWAIT and takes the actual company FOR UPDATE fence.
The runtime still checks grants for CicloMensal, PecaConteudo and Tarefa;
it fences existing company rows, validates the expected revision, preserves
protected production actions, and commits its private replay receipt
atomically. No challenge, HTTP import/route, UI control, worker, scheduler,
third-party action or real data activation added. An absent/denied scope does
not supply a graph or allow a write.

Test commands:
- node --test migration/vps-auth-pilot/native-cycle-reconciliation.test.mjs
- python migration/vps-auth-pilot/native-cycle-lock-capability-pg16.py /path/to/local/PG16/bin

The former covers the unchanged planning rules, changes and no-op/replay/rollback
with a disposable fixture. The latter exercises the exact SQL on real PG16
with a local fixture, separate connections and an ephemeral password. No
credentials or addresses from a real DB are used. Discard this checkout and
isolated DB to roll back QA. Blocking release items: reviewed alternative to
prod schema locks or accepted additive ACL migration, exact sandbox integration
of auth and writes in a single transaction, approved functional front door and
QA against a restored copy, fresh graph census, nominal deployment gate and
rollback proof. Do not promote the design by weakening any gate.
