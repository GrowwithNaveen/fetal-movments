# Recovery without discarding records

The phone’s active recovery record is the source of original movement IDs,
timestamps, quadrants, pending corrections, intensity and completion intent.
Do not replace it with invented events derived from a screenshot’s totals.

## Completion-only outbox

New active sessions, Undo and draft notes stay under the original browser recovery
key. Reopening the same browser/profile/origin restores the exact draft. Closing
the tab is safe after a local write; clearing browser data or losing the device
can lose an unfinished draft because it has not reached Sheets yet.

Complete session persists the chosen intensity, trimmed notes and original
completion timestamp before uploading. A separate copy is retained at the key
plus :submitted: and the session ID. A backup write failure stops submission.
The POST /api/sessions/[id]/submit endpoint validates the full recovery snapshot,
reuses original event IDs and writes the parent, events, corrections and completion
metadata in one atomic batch. Retried requests preserve the same timestamps and
notes. The recovery key is cleared only after every submitted field is confirmed.

Older recovery records remain readable. Active records wait for explicit
completion; records already carrying completion intent can retry on reopening.
Existing saved movements not present on the phone are retained. Conflicting IDs,
start times, completed details, duplicate rows and missing correction payloads
stop saving for review rather than overwrite or invent data.

Delete uses a recoverable deleted_at marker. It does not purge original rows.
All new and legacy mutation routes reject a deleted session ID, even if an old
phone tries to restore or submit it later. A cancelled, never-uploaded draft is
simply removed locally after confirmation. An already-submitting session cannot
be cancelled because the server may have committed it already.

The existing /restore endpoint and local operator tool remain available for
reviewed recovery without forcing session completion. Operator restoration and
new submission both preserve notes. No automatic deletion of private submission
backups occurs.

## Recovering an existing deployed version without a code release

Export the recovery JSON from the affected phone in the SAME browser/profile
and SAME origin as the affected tracker. A new localhost or preview URL cannot
read storage belonging to the production URL. If using a one-time JavaScript
download helper, it must only read the known recovery key and download a local
JSON file; it must not clear storage or send data to a third party.

Keep a verified byte-for-byte copy outside Git. Use the local operator tool:

```sh
npm run recover:session -- /absolute/path/recovery.json
```

The default is a preview with a read-only Google scope and a transport that
rejects every write, including schema initialization. It validates the original
payload, conflicts, correction metadata, and the resulting counts.

To apply a reviewed restoration, supply the exact session UUID and counts:

```sh
npm run recover:session -- /absolute/path/recovery.json --apply --expect-session UUID --expect-kicks N --expect-rotations N
```

Before any mutation, the tool saves the original phone file, all tracking tabs
with formulas, a full Sheet grid snapshot, and an audit journal in
recovery-backups/. Files are private on disk, ignored by Git and Vercel, and
contain no service-account keys. It then restores atomically, verifies counts
and corrections, and compares unrelated rows against their originals. Stable
UUIDs make retries safe after a lost response. It does not mark sessions
complete or create timestamps/intensity from guesses.

The legacy deployed app can read the restored records using its existing API;
the one-off data recovery does not require a GitHub push or deployment. A local
code fix still needs a separately authorized release to become available on
phones for future incidents.
