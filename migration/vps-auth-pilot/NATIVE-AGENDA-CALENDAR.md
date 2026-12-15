# Native Agenda and Calendar queue
Baseline 7e3b54d: 600 legacy, 86 native and 128 targeted frontend tests, Chromium operational reads and worker role checks approved.
This candidate enables explicitly gated Agenda create/update/archive/restore via the original authorized command and original React agenda editing flow. The adapter validates required fields, dates and times, same-company links, active assigned staff, and the original access policy. Archive is soft, no physical local deletion. The calendar job and minimal command receipt commit with the canonical row; audit failure rolls everything back. A stable command ID prevents duplicate create and a changed intent conflicts. Revision-based coalescing queues the most recent desired state. No claim of live synchronization on local save. The original standalone agenda flow can still require an unsupported task create; no full task/contract/CRM mutation parity in this change.

Calendar consumer uses a separately approved non-primary tenant calendar, stored stable event binding, exact private tenant/agenda tags, provider GET confirmation, ETag preconditions, no invitation sending. Repeated create uses the reserved ID and recovers lost acknowledgement. Cancellation/archiving only removes a matching managed remote event; restore after confirmed cancellation creates a fresh event. Ambiguous duplicates, foreign tags, external attendees/recurrence/conferencing, changed destination, missing previously confirmed remote event or uncertain verification block or retry rather than silently overwrite. All provider writes recheck the local revision; an in-flight request may finish after a revision changes, then the latest pending job reconciles it. The worker never stores token data. Google docs: https://developers.google.com/workspace/calendar/api/v3/reference/events/insert and https://developers.google.com/workspace/calendar/api/guides/version-resources.

Synthetic provider fixtures only; no actual Calendar credentials or events. The Calendar worker still needs its explicit scoped role, credential resolver (Calendar scope), service/timer and destination reconciliation before live use. Gates default false; no production schema application or activation. No WhatsApp/Meta/OpenAI/push implementation in this patch. No full app lint/typecheck/browser mutation verification yet. Rollback by reverting candidate commit before production; preserve receipts/remote events, no automated destructive rollback. NO-GO for release until full parity and real data/provider checks.

Follow-up candidate: Calendar now has a dedicated role, separate OAuth
resolver, bounded tick runner, and inactive systemd service/timer templates.
See NATIVE-WORKER-SERVICES.md for schema order, credential separation and host
configuration prerequisites. No real credentials, provider traffic or
activation are introduced by these files.

## Read-only destination preflight before controlled Google QA
A primary calendar can have a canonical ID distinct from the literal `primary`.
Do not treat substituting that ID as evidence of a separate calendar.
Use `checkCalendarDestination` in `calendar-destination-preflight.mjs` from
an operator-only process: supply the pre-approved secondary ID, the expected
canonical primary ID of the exact worker account, and a short-lived **read-only
metadata** access token for that same account. Source the token through the
approved secure process, never command arguments, Git, or chat. Use the
`https://www.googleapis.com/auth/calendar.calendarlist.readonly` scope for this
separate check; do not broaden the event worker credential. See [CalendarList:
get](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList/get).
The verifier makes only two Google CalendarList GETs (or stops earlier), and
reports status codes without calendar IDs or tokens. Primary aliases, a wrong
account, read-only access or uncertain metadata block the check.
Approval is still a separate operator step: keep timers off, do not populate
the live gate on successful preflight, and do not replay historical Agenda as
new events. First validate on the reviewed secondary with explicitly selected
synthetic events and no guests. Keep existing primary data and bindings intact.
