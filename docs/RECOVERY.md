# Recovery without discarding records

The phone’s active recovery record is the source of original movement IDs,
timestamps, quadrants, pending corrections, intensity and completion intent.
Do not replace it with invented events derived from a screenshot’s totals.

## Missing saved session

The personal HTTP adapter preserves error codes. Only an actual 404 with
SESSION_NOT_FOUND enables **Restore this session**. Generic 404s, connection
failures and permission errors do not trigger recreation.

The app first saves a separate browser backup under the original recovery key
plus :backup: and a unique suffix. A failed backup write stops restoration. The
user can also download the original recovery JSON. Backups remain after a
successful completion; there is no automatic backup deletion.

Restoration sends the full validated recovery copy to POST
/api/sessions/[id]/restore. The existing IDs and start time are retained. The
server validates conflicts and writes the missing parent, movements and undo
ledger together in one atomic Sheets batch. Original intensity is preserved.
The restore endpoint itself never marks a session complete; the client can
subsequently resume its original pending save request through the normal flow.

Pre-existing events and corrections are retained. Conflicting IDs or start
times, missing original payloads for earlier corrections, completed sessions
with missing records, and duplicate/unlabelled saved rows stop restoration for
review rather than overwrite, guess or delete data.

On every remote merge, active events absent from the server are returned to the
upload queue with their original IDs, even if acknowledged previously. Server
undo records continue to suppress removed movements. A completed remote session
with missing local records remains blocked for review.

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
