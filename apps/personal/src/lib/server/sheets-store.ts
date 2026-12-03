import { CORNER_QUADRANTS, MAX_SESSION_NOTES, QUADRANTS, isSessionIntensity, type MovementEvent, type MovementUndo, type Session, type SessionIntensity } from "@movement/tracker/types";
import { TrackerError } from "./errors";
import { parseRecovery, type Recovery } from "@movement/tracker/recovery";

export const LEGACY_SESSION_HEADERS = ["session_id", "started_at", "completed_at", "total_kicks", "total_rotations", "upper_left_kicks", "upper_right_kicks", "lower_left_kicks", "lower_right_kicks", "upper_left_rotations", "upper_right_rotations", "lower_left_rotations", "lower_right_rotations"];
export const INTENSITY_SESSION_HEADERS = [...LEGACY_SESSION_HEADERS, "intensity"];
export const SESSION_HEADERS = [...INTENSITY_SESSION_HEADERS, "notes", "deleted_at"];
export const LEGACY_EVENT_HEADERS = ["event_id", "session_id", "event_type", "quadrant", "recorded_at"];
export const EVENT_HEADERS = LEGACY_EVENT_HEADERS;
export const UNDO_HEADERS = [...LEGACY_EVENT_HEADERS, "undone_at"];
export type CellValue = string | number;
export interface SheetTransport {
  request<T>(path: string, method?: "GET" | "POST", body?: unknown): Promise<T>;
}
interface SheetInfo { properties: { sheetId: number; title: string; gridProperties?: { columnCount?: number } } }
interface ValuesResponse { valueRanges?: { values?: CellValue[][] }[] }
type SheetRequest = Record<string, unknown>;
type TabName = "Sessions" | "Events" | "UndoEvents";
const TAB_NAMES: TabName[] = ["Sessions", "Events", "UndoEvents"];

function cells(values: CellValue[], formulas = false) {
  return values.map((value) => ({ userEnteredValue: typeof value === "number" ? { numberValue: value } : formulas && value.startsWith("=") ? { formulaValue: value } : { stringValue: value } }));
}
function sameEvent(a: MovementEvent, b: MovementEvent) {
  return a.id === b.id && a.sessionId === b.sessionId && a.type === b.type && a.quadrant === b.quadrant && a.recordedAt === b.recordedAt;
}
function parseEvent(row: CellValue[]): MovementEvent | null {
  if (!row[0]) return null;
  if (typeof row[0] !== "string" || typeof row[1] !== "string" || (row[2] !== "kick" && row[2] !== "rotation") || !QUADRANTS.includes(row[3] as never) || typeof row[4] !== "string" || !Number.isFinite(Date.parse(row[4]))) {
    throw new TrackerError("A movement in your Google Sheet could not be read. Please check the Events tab.", "SHEET_DATA_INVALID", 503);
  }
  return { id: row[0], sessionId: row[1], type: row[2], quadrant: row[3] as MovementEvent["quadrant"], recordedAt: row[4] };
}

export class SheetsStore {
  private schemaPromise: Promise<Record<TabName, number>> | null = null;
  private readonly mutations = new Map<string, Promise<void>>();
  constructor(private readonly transport: SheetTransport) {}

  private async withSessionLock<T>(id: string, work: () => Promise<T>): Promise<T> {
    // Supplementary ordering within one server instance. Cross-instance retry
    // idempotency is provided by the atomic Sheets append/deduplicate batch.
    const previous = this.mutations.get(id) ?? Promise.resolve();
    const result = previous.then(work);
    const settled = result.then(() => {}, () => {});
    this.mutations.set(id, settled);
    try { return await result; } finally {
      if (this.mutations.get(id) === settled) this.mutations.delete(id);
    }
  }

  private async batch(requests: SheetRequest[]) {
    await this.transport.request(":batchUpdate", "POST", { requests });
  }

  private async loadSchema(): Promise<Record<TabName, number>> {
    const metadataPath = "?fields=sheets(properties(sheetId,title,gridProperties(columnCount)))";
    let metadata = await this.transport.request<{ sheets?: SheetInfo[] }>(metadataPath);
    const titles = new Set(metadata.sheets?.map((sheet) => sheet.properties.title));
    const missing = TAB_NAMES.filter((title) => !titles.has(title));
    if (missing.length) {
      try {
        await this.batch(missing.map((title) => ({ addSheet: { properties: { title, gridProperties: { rowCount: 1000, columnCount: title === "Sessions" ? SESSION_HEADERS.length : title === "Events" ? 5 : 6, frozenRowCount: 1 } } } })));
      } catch (error) {
        // Another server may have created the tabs at the same time. Re-read
        // before deciding whether initialization actually failed.
        metadata = await this.transport.request<{ sheets?: SheetInfo[] }>(metadataPath);
        if (missing.some((title) => !metadata.sheets?.some((sheet) => sheet.properties.title === title))) throw error;
      }
      metadata = await this.transport.request<{ sheets?: SheetInfo[] }>(metadataPath);
    }
    const ids = {} as Record<TabName, number>;
    for (const title of TAB_NAMES) {
      const sheet = metadata.sheets?.find((entry) => entry.properties.title === title);
      if (!sheet) throw new TrackerError("The tracking tabs could not be prepared. Please retry.", "SHEET_UNAVAILABLE", 503);
      ids[title] = sheet.properties.sheetId;
    }
    // Read each used tab before upgrading: an unlabelled/foreign column must not
    // be overwritten, and a legacy tab may have only thirteen physical columns.
    const response = await this.transport.request<ValuesResponse>("/values:batchGet?ranges=Sessions&ranges=Events&ranges=UndoEvents&valueRenderOption=UNFORMATTED_VALUE");
    const requests: SheetRequest[] = [];
    for (const [index, title] of TAB_NAMES.entries()) {
      const rows = response.valueRanges?.[index]?.values ?? [];
      const expected = title === "Sessions" ? SESSION_HEADERS : title === "Events" ? EVENT_HEADERS : UNDO_HEADERS;
      const legacy = title === "Sessions"
        ? [SESSION_HEADERS.slice(0, 15), INTENSITY_SESSION_HEADERS, LEGACY_SESSION_HEADERS].find(headers =>
          headers.every((header, column) => rows[0]?.[column] === header) &&
          rows[0]?.slice(headers.length).every(value => value === "")) ?? expected
        : expected;
      const columnCount = metadata.sheets?.find((sheet) => sheet.properties.title === title)?.properties.gridProperties?.columnCount;
      if (columnCount !== undefined && columnCount < expected.length) {
        requests.push({ appendDimension: { sheetId: ids[title], dimension: "COLUMNS", length: expected.length - columnCount } });
      }
      if (!rows.some((row) => row.some((value) => value !== ""))) {
        requests.push({ updateCells: { start: { sheetId: ids[title], rowIndex: 0, columnIndex: 0 }, rows: [{ values: cells(expected) }], fields: "userEnteredValue" } });
      } else if (expected.length > legacy.length && legacy.every((header, column) => rows[0]?.[column] === header) &&
        (rows[0]?.[legacy.length] === undefined || rows[0][legacy.length] === "") && !rows.some((row) => row.slice(legacy.length).some((value) => value !== ""))) {
        // Upgrade only the new trailing header; existing values/formulas are retained.
        requests.push({ updateCells: { start: { sheetId: ids[title], rowIndex: 0, columnIndex: legacy.length }, rows: [{ values: cells(expected.slice(legacy.length)) }], fields: "userEnteredValue" } });
      } else if (expected.some((header, column) => rows[0]?.[column] !== header) || (rows[0]?.length ?? 0) > expected.length) {
        throw new TrackerError(`The ${title} tab has different column headings. Please use a blank spreadsheet or restore the headings in the setup guide.`, "SHEET_SCHEMA_INVALID", 503);
      } else if (rows.some((row) => row.slice(expected.length).some((value) => value !== ""))) {
        throw new TrackerError(`The ${title} tab has data outside the expected columns. Please keep those columns before checking the setup guide.`, "SHEET_SCHEMA_INVALID", 503);
      }
    }
    if (requests.length) await this.batch(requests);
    return ids;
  }

  private async schema() {
    if (!this.schemaPromise) this.schemaPromise = this.loadSchema().catch((error) => { this.schemaPromise = null; throw error; });
    return this.schemaPromise;
  }

  private async read() {
    await this.schema();
    const result = await this.transport.request<ValuesResponse>("/values:batchGet?ranges=Sessions!A:P&ranges=Events!A:E&ranges=UndoEvents!A:F&valueRenderOption=UNFORMATTED_VALUE");
    const sessionRows = result.valueRanges?.[0]?.values?.slice(1) ?? [];
    const events = new Map<string, MovementEvent>();
    const undos = new Map<string, MovementUndo>();
    for (const row of result.valueRanges?.[2]?.values?.slice(1) ?? []) {
      const event = parseEvent(row);
      if (!event) continue;
      if (typeof row[5] !== "string" || !Number.isFinite(Date.parse(row[5])) || Date.parse(row[5]) < Date.parse(event.recordedAt)) {
        throw new TrackerError("An undo in your Google Sheet could not be read. Please check the UndoEvents tab.", "SHEET_DATA_INVALID", 503);
      }
      if (!undos.has(event.id)) undos.set(event.id, { event, undoneAt: row[5] });
    }
    const eventRowIndices = new Map<string, number>();
    const eventStoredSessionIds = new Map<string, string>();
    for (const [index, row] of (result.valueRanges?.[1]?.values?.slice(1) ?? []).entries()) {
      const event = parseEvent(row);
      if (!event) continue;
      if (!events.has(event.id)) {
        const original = undos.get(event.id)?.event;
        if (original && !sameEvent({ ...event, sessionId: event.sessionId || original.sessionId }, original)) {
          throw new TrackerError("An undone movement does not match its saved record. Please keep your sheet before troubleshooting.", "SHEET_DATA_INVALID", 503);
        }
        events.set(event.id, original ?? event);
        eventRowIndices.set(event.id, index + 1);
        eventStoredSessionIds.set(event.id, event.sessionId);
      }
    }
    // A ledger write may have succeeded while the original Events write was
    // still pending. The original event remains canonical for all UUID retries.
    for (const undo of undos.values()) if (!events.has(undo.event.id)) events.set(undo.event.id, undo.event);
    const sessions = new Map<string, { session: Session; rowIndex: number; deletedAt?: string }>();
    sessionRows.forEach((row, index) => {
      if (!row[0]) return;
      const id = String(row[0]);
      if (sessions.has(id)) return;
      if (typeof row[1] !== "string" || !Number.isFinite(Date.parse(row[1])) || (row[2] && !Number.isFinite(Date.parse(String(row[2]))))) {
        throw new TrackerError("A session in your Google Sheet could not be read. Please check the Sessions tab.", "SHEET_DATA_INVALID", 503);
      }
      if (row[13] !== undefined && row[13] !== "" && !isSessionIntensity(row[13])) {
        throw new TrackerError("A session intensity in your Google Sheet could not be read. Please use a number from 1 to 3 in the intensity column.", "SHEET_DATA_INVALID", 503);
      }
      if (row[14] !== undefined && (typeof row[14] !== "string" || row[14].length > MAX_SESSION_NOTES)) throw new TrackerError("A session note could not be read. Please check the Notes column.", "SHEET_DATA_INVALID", 503);
      if (row[15] && (typeof row[15] !== "string" || !Number.isFinite(Date.parse(row[15])))) throw new TrackerError("A deleted session marker could not be read.", "SHEET_DATA_INVALID", 503);
      sessions.set(id, { rowIndex: index + 1, ...(row[15] ? { deletedAt: String(row[15]) } : {}), session: { id, startedAt: row[1], completedAt: row[2] ? String(row[2]) : null, ...(isSessionIntensity(row[13]) ? { intensity: row[13] } : {}), ...(row[14] ? { notes: String(row[14]) } : {}), events: [] } });
    });
    for (const event of events.values()) {
      const session = sessions.get(event.sessionId)?.session;
      if (!session) continue;
      if (undos.has(event.id)) (session.undoneEventIds ??= []).push(event.id);
      else session.events.push(event);
    }
    for (const { session } of sessions.values()) session.events.sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
    const restoreSafe = (result.valueRanges ?? []).every(range => {
      const seen = new Set<string>();
      return (range.values?.slice(1) ?? []).every(row => {
        if (!row[0]) return !row.some(value => value !== "");
        const id = String(row[0]).toLowerCase();
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    });
    return { sessions, events, undos, eventRowIndices, eventStoredSessionIds, restoreSafe };
  }

  private async appendUnique(title: TabName, values: CellValue[], formulas = false) {
    const ids = await this.schema();
    // One atomic batch: a response lost in transit can safely be retried on any
    // server. Sheets retains the first UUID row and removes later duplicates.
    // There is no read-before-append-only idempotency assumption or process lock.
    await this.batch([
      { appendCells: { sheetId: ids[title], rows: [{ values: cells(values, formulas) }], fields: "userEnteredValue" } },
      { deleteDuplicates: { range: { sheetId: ids[title], startRowIndex: 1, startColumnIndex: 0, endColumnIndex: title === "Sessions" ? SESSION_HEADERS.length : title === "Events" ? 5 : 6 }, comparisonColumns: [{ sheetId: ids[title], dimension: "COLUMNS", startIndex: 0, endIndex: 1 }] } }
    ]);
  }

  async listSessions(): Promise<Session[]> {
    const { sessions } = await this.read();
    return Array.from(sessions.values()).filter(entry => !entry.deletedAt).map(entry => entry.session).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  }

  async getSession(id: string): Promise<Session> {
    const entry = (await this.read()).sessions.get(id);
    if (!entry) throw new TrackerError("This session could not be found. Please retry.", "SESSION_NOT_FOUND", 404);
    this.assertNotDeleted(entry);
    return entry.session;
  }

  private assertNotDeleted(entry: { deletedAt?: string } | undefined) {
    if (entry?.deletedAt) throw new TrackerError("This session was deleted. Your local copy has been kept; it will not be uploaded again.", "SESSION_DELETED", 409);
  }

  private restorePlan(input: Recovery, current: Awaited<ReturnType<SheetsStore["read"]>>, ids: Record<TabName, number>, finalizing = false) {
    // Validate and clone first; never mutate the caller's only recovery copy.
    const recovery = parseRecovery(JSON.stringify(input));
    const local = recovery.session;
    if (!current.restoreSafe) throw new TrackerError("Duplicate or unlabelled saved rows need review before restoration. No recovery records have been written.", "RECOVERY_CONFLICT", 409);
    this.assertNotDeleted(current.sessions.get(local.id));
    const existing = current.sessions.get(local.id)?.session;
    const conflict = () => new TrackerError("The saved records differ from this recovery copy. Both copies have been kept for review.", "RECOVERY_CONFLICT", 409);
    if (existing && Date.parse(existing.startedAt) !== Date.parse(local.startedAt)) throw conflict();
    if (existing?.intensity != null && local.intensity != null && existing.intensity !== local.intensity && (!finalizing || existing.completedAt)) throw conflict();
    const requestedUndos = new Map((recovery.pendingUndos ?? []).map(undo => [undo.event.id, undo]));
    const incoming = new Map<string, MovementEvent>();
    for (const event of [...local.events, ...[...requestedUndos.values()].map(undo => undo.event)]) {
      if (Date.parse(event.recordedAt) < Date.parse(local.startedAt)) throw conflict();
      const duplicate = incoming.get(event.id);
      if (duplicate && !sameEvent(duplicate, event)) throw conflict();
      incoming.set(event.id, event);
      const saved = current.events.get(event.id);
      // A missing ledger can be recovered only from an exact original undo payload.
      const canonical = saved && saved.sessionId === "" && requestedUndos.has(event.id) ? { ...saved, sessionId: local.id } : saved;
      if (canonical && !sameEvent(canonical, event)) throw conflict();
    }
    const removed = new Set([...(local.undoneEventIds ?? []), ...[...current.undos.values()].filter(undo => undo.event.sessionId === local.id).map(undo => undo.event.id)]);
    for (const id of removed) {
      const saved = current.undos.get(id);
      const requested = requestedUndos.get(id);
      if (saved && saved.event.sessionId !== local.id) throw conflict();
      if (saved && requested && (!sameEvent(saved.event, requested.event) || Date.parse(saved.undoneAt) > Date.parse(requested.undoneAt))) throw conflict();
      // IDs alone cannot reconstruct the original movement or its undo time.
      if (!saved && !requested) throw new TrackerError("An earlier correction needs its original record before this session can be restored. Your backup has been kept for review.", "RECOVERY_NEEDS_REVIEW", 409);
    }
    const events = new Map((existing?.events ?? []).map(event => [event.id, event]));
    // Preserve orphaned server movements if the parent row alone went missing.
    for (const event of current.events.values()) if (event.sessionId === local.id) events.set(event.id, event);
    for (const event of local.events) events.set(event.id, event);
    for (const id of removed) events.delete(id);
    const result: Session = {
      id: local.id, startedAt: existing?.startedAt ?? local.startedAt,
      completedAt: existing?.completedAt ?? null,
      ...(existing?.intensity != null || local.intensity != null ? { intensity: existing?.intensity ?? local.intensity } : {}),
      ...(existing?.notes !== undefined || local.notes !== undefined ? { notes: local.notes ?? existing?.notes } : {}),
      events: [...events.values()].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)),
      ...(removed.size ? { undoneEventIds: [...removed] } : {})
    };
    if (existing?.completedAt) {
      if (local.events.some(event => !existing.events.some(saved => sameEvent(saved, event))) || [...removed].some(id => !existing.undoneEventIds?.includes(id))) {
        throw new TrackerError("This session was completed elsewhere. Its records and your backup need review before any changes are made.", "SESSION_COMPLETED", 409);
      }
      return { session: result, requests: [] as SheetRequest[] };
    }
    const requests: SheetRequest[] = [];
    const pendingRows: Record<TabName, CellValue[][]> = { Sessions: [], Events: [], UndoEvents: [] };
    if (!existing) pendingRows.Sessions.push([local.id, local.startedAt, "", ...this.summaryFormulas(local.id), local.intensity ?? "", local.notes ?? ""]);
    else if (existing.intensity == null && local.intensity != null) {
      requests.push({ updateCells: { start: { sheetId: ids.Sessions, rowIndex: current.sessions.get(local.id)!.rowIndex, columnIndex: 13 }, rows: [{ values: cells([local.intensity]) }], fields: "userEnteredValue" } });
    }
    if (existing && existing.notes === undefined && local.notes) {
      requests.push({ updateCells: { start: { sheetId: ids.Sessions, rowIndex: current.sessions.get(local.id)!.rowIndex, columnIndex: 14 }, rows: [{ values: cells([local.notes]) }], fields: "userEnteredValue" } });
    }
    for (const event of local.events) if (!removed.has(event.id) && !current.events.has(event.id)) {
      pendingRows.Events.push([event.id, local.id, event.type, event.quadrant, event.recordedAt]);
    }
    for (const id of removed) {
      const undo = current.undos.get(id) ?? requestedUndos.get(id)!;
      if (!current.undos.has(id)) pendingRows.UndoEvents.push([id, local.id, undo.event.type, undo.event.quadrant, undo.event.recordedAt, undo.undoneAt]);
      const rowIndex = current.eventRowIndices.get(id);
      if (rowIndex === undefined) pendingRows.Events.push([id, "", undo.event.type, undo.event.quadrant, undo.event.recordedAt]);
      else if (current.eventStoredSessionIds.get(id) !== "") {
        requests.push({ updateCells: { start: { sheetId: ids.Events, rowIndex, columnIndex: 1 }, rows: [{ values: cells([""]) }], fields: "userEnteredValue" } });
      }
    }
    for (const title of TAB_NAMES) if (pendingRows[title].length) {
      const sheetId = ids[title];
      requests.push(
        { appendCells: { sheetId, rows: pendingRows[title].map(row => ({ values: row.flatMap((value, index) => cells([value], title === "Sessions" && index >= 3 && index <= 12)) })), fields: "userEnteredValue" } },
        { deleteDuplicates: { range: { sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: title === "Sessions" ? SESSION_HEADERS.length : title === "Events" ? 5 : 6 }, comparisonColumns: [{ sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: 1 }] } }
      );
    }
    return { session: result, requests };
  }

  async previewRestore(recovery: Recovery) {
    const current = await this.read();
    const plan = this.restorePlan(recovery, current, await this.schema());
    return { session: plan.session, writeRequests: plan.requests.length };
  }

  async restoreSession(recovery: Recovery): Promise<Session> {
    return this.withSessionLock(recovery.session.id, async () => {
      const current = await this.read();
      const plan = this.restorePlan(recovery, current, await this.schema());
      // Parent, movements and undo ledger become visible in ONE atomic batch.
      // An old phone retry can never see an empty newly-created parent session.
      if (plan.requests.length) await this.batch(plan.requests);
      const saved = await this.getSession(recovery.session.id);
      if ((plan.session.intensity != null && saved.intensity !== plan.session.intensity) || plan.session.events.some(event => !saved.events.some(confirmed => sameEvent(event, confirmed))) ||
        (plan.session.undoneEventIds ?? []).some(id => !saved.undoneEventIds?.includes(id))) {
        throw new TrackerError("Restored records could not all be confirmed yet. Keep your backup and retry.", "SAVE_UNCONFIRMED", 503);
      }
      return saved;
    });
  }

  /** Complete the exact local snapshot in one atomic Sheets batch. */
  async saveCompletedSession(input: Recovery): Promise<Session> {
    const recovery = parseRecovery(JSON.stringify(input));
    const completedAt = recovery.completionRequestedAt;
    if (!completedAt || !isSessionIntensity(recovery.session.intensity)) throw new TrackerError("Choose an intensity and complete this session before uploading.", "INVALID_RECORD");
    const intensity = recovery.session.intensity;
    return this.withSessionLock(recovery.session.id, async () => {
      const current = await this.read();
      const ids = await this.schema();
      const plan = this.restorePlan(recovery, current, ids, true);
      const latest = Math.max(Date.parse(plan.session.startedAt), ...plan.session.events.map(event => Date.parse(event.recordedAt)), ...(recovery.pendingUndos ?? []).map(undo => Date.parse(undo.undoneAt)));
      if (Date.parse(completedAt) < latest) throw new TrackerError("The completion time is before a recorded movement. Please check your device’s clock.", "INVALID_RECORD");
      const entry = current.sessions.get(recovery.session.id);
      const notes = recovery.session.notes ?? "";
      if (entry?.session.completedAt) {
        if (entry.session.completedAt !== completedAt || entry.session.intensity !== recovery.session.intensity || (entry.session.notes ?? "") !== notes) throw new TrackerError("This session was already completed with different details. Both copies have been kept for review.", "RECOVERY_CONFLICT", 409);
        return entry.session;
      }
      if (entry) {
        plan.requests.push({ updateCells: { start: { sheetId: ids.Sessions, rowIndex: entry.rowIndex, columnIndex: 2 }, rows: [{ values: [...cells([completedAt]), ...cells(this.summaryFormulas(recovery.session.id), true), ...cells([intensity, notes])] }], fields: "userEnteredValue" } });
      } else {
        // Set completion metadata on the parent being appended by the restore plan.
        // Notes always remain literal text, including text beginning with '='.
        const append = plan.requests.map(request => request.appendCells as { sheetId: number; rows: { values: ReturnType<typeof cells> }[] } | undefined).find(append => append?.sheetId === ids.Sessions)!;
        append.rows[0].values = [...cells([recovery.session.id, recovery.session.startedAt, completedAt]), ...cells(this.summaryFormulas(recovery.session.id), true), ...cells([intensity, notes])];
      }
      await this.batch(plan.requests);
      const saved = await this.getSession(recovery.session.id);
      // A lost response can retry the same IDs; conflicting retries cannot
      // silently clear the phone's outbox or replace completed metadata.
      if (saved.completedAt !== completedAt || saved.intensity !== recovery.session.intensity || (saved.notes ?? "") !== notes ||
        plan.session.events.some(event => !saved.events.some(existing => sameEvent(event, existing))) ||
        (plan.session.undoneEventIds ?? []).some(id => !saved.undoneEventIds?.includes(id))) throw new TrackerError("The full session has not been confirmed. Your local copy is still here; please retry.", "SAVE_UNCONFIRMED", 503);
      return saved;
    });
  }

  /** Recoverable deletion: keep original rows and block any delayed upload. */
  async deleteSession(id: string): Promise<void> {
    return this.withSessionLock(id, async () => {
      const current = await this.read();
      const entry = current.sessions.get(id);
      if (!entry || entry.deletedAt) return;
      if (!current.restoreSafe) throw new TrackerError("Duplicate saved rows need review before this session can be deleted. Nothing has changed.", "RECOVERY_CONFLICT", 409);
      const ids = await this.schema();
      await this.batch([{ updateCells: { start: { sheetId: ids.Sessions, rowIndex: entry.rowIndex, columnIndex: 15 }, rows: [{ values: cells([new Date().toISOString()]) }], fields: "userEnteredValue" } }]);
      const after = (await this.read()).sessions.get(id);
      if (after && !after.deletedAt) throw new TrackerError("Deletion has not been confirmed. Please retry.", "SAVE_UNCONFIRMED", 503);
    });
  }

  private summaryFormulas(id: string): string[] {
    const total = (type: string, quadrant?: string) => `=COUNTIFS(Events!B2:B,"${id}",Events!C2:C,"${type}"${quadrant ? `,Events!D2:D,"${quadrant}"` : ""})`;
    // Keep the ten existing summary columns in their original positions.
    // Totals already include every region; center detail stays in Events.
    return [total("kick"), total("rotation"), ...CORNER_QUADRANTS.map((quadrant) => total("kick", quadrant)), ...CORNER_QUADRANTS.map((quadrant) => total("rotation", quadrant))];
  }

  async createSession(id: string, startedAt: string): Promise<Session> {
    return this.withSessionLock(id, () => this.createSessionUnlocked(id, startedAt));
  }

  private async createSessionUnlocked(id: string, startedAt: string): Promise<Session> {
    const entry = (await this.read()).sessions.get(id);
    this.assertNotDeleted(entry);
    const existing = entry?.session;
    if (existing) {
      if (existing.startedAt !== startedAt) throw new TrackerError("This session identifier is already in use. Please retry.", "ID_CONFLICT", 409);
      return existing;
    }
    await this.appendUnique("Sessions", [id, startedAt, "", ...this.summaryFormulas(id), ""], true);
    const session = await this.getSession(id);
    if (session.startedAt !== startedAt) throw new TrackerError("This session identifier is already in use. Please retry.", "ID_CONFLICT", 409);
    return session;
  }

  async recordEvent(event: MovementEvent): Promise<MovementEvent> {
    return this.withSessionLock(event.sessionId, () => this.recordEventUnlocked(event));
  }

  private async recordEventUnlocked(event: MovementEvent): Promise<MovementEvent> {
    const initial = await this.read();
    this.assertNotDeleted(initial.sessions.get(event.sessionId));
    const existing = initial.events.get(event.id);
    if (existing) {
      if (!sameEvent(existing, event)) throw new TrackerError("This movement identifier is already in use. Please retry.", "ID_CONFLICT", 409);
      return existing;
    }
    const session = initial.sessions.get(event.sessionId)?.session;
    if (!session) throw new TrackerError("The session has not been saved yet. Please retry.", "SESSION_NOT_FOUND", 404);
    if (session.completedAt) throw new TrackerError("This session is already complete. Your pending movement is still on this device.", "SESSION_COMPLETED", 409);
    if (Date.parse(event.recordedAt) < Date.parse(session.startedAt)) throw new TrackerError("This movement was recorded before the session began.", "INVALID_RECORD");
    await this.appendUnique("Events", [event.id, event.sessionId, event.type, event.quadrant, event.recordedAt]);
    const canonical = (await this.read()).events.get(event.id);
    if (!canonical) throw new TrackerError("The movement has not been confirmed yet. Please retry.", "SAVE_UNCONFIRMED", 503);
    if (!sameEvent(canonical, event)) throw new TrackerError("This movement identifier is already in use. Please retry.", "ID_CONFLICT", 409);
    return canonical;
  }

  async undoEvent(undo: MovementUndo): Promise<MovementUndo> {
    if (!Number.isFinite(Date.parse(undo.undoneAt)) || Date.parse(undo.undoneAt) < Date.parse(undo.event.recordedAt)) {
      throw new TrackerError("The undo time is before the movement. Please check your device’s clock.", "INVALID_RECORD");
    }
    return this.withSessionLock(undo.event.sessionId, () => this.undoEventUnlocked(undo));
  }

  private async undoEventUnlocked(undo: MovementUndo): Promise<MovementUndo> {
    const { event } = undo;
    let current = await this.read();
    this.assertNotDeleted(current.sessions.get(event.sessionId));
    const existing = current.events.get(event.id);
    if (existing && !sameEvent(existing, event)) throw new TrackerError("This movement identifier is already in use. Please retry.", "ID_CONFLICT", 409);
    const confirmed = current.undos.get(event.id);
    const entry = current.sessions.get(event.sessionId);
    if (!entry) throw new TrackerError("The session has not been saved yet. Please retry.", "SESSION_NOT_FOUND", 404);
    // A retry can acknowledge a durable tombstone after completion, but it
    // cannot introduce a new correction into a completed session.
    if (entry.session.completedAt && !confirmed) throw new TrackerError("This session is already complete. Its saved movements cannot be changed.", "SESSION_COMPLETED", 409);
    if (Date.parse(event.recordedAt) < Date.parse(entry.session.startedAt)) throw new TrackerError("This movement was recorded before the session began.", "INVALID_RECORD");
    if (!confirmed) {
      // Save the full original event before touching Events. Both a missing
      // original upload and a lost response are then safe to recover.
      await this.appendUnique("UndoEvents", [event.id, event.sessionId, event.type, event.quadrant, event.recordedAt, undo.undoneAt]);
      current = await this.read();
      const canonical = current.undos.get(event.id);
      if (!canonical || !sameEvent(canonical.event, event)) throw new TrackerError("This movement identifier is already in use. Please retry.", "ID_CONFLICT", 409);
    }
    if (!current.eventRowIndices.has(event.id)) {
      // Empty B is a backward-compatible tombstone: old clients ignore this
      // orphaned movement and reject late uploads of its already-used UUID.
      await this.appendUnique("Events", [event.id, "", event.type, event.quadrant, event.recordedAt]);
      current = await this.read();
    }
    const ids = await this.schema();
    const rowIndex = current.eventRowIndices.get(event.id);
    const sessionEntry = current.sessions.get(event.sessionId);
    if (rowIndex === undefined || !sessionEntry) throw new TrackerError("The undo has not been confirmed yet. Please retry.", "SAVE_UNCONFIRMED", 503);
    // Keep A:E unchanged in shape for the deployed app. Clear only the session
    // link on the canonical row; full original data stays in UndoEvents. Existing
    // COUNTIFS exclude blank B automatically. Repair this step on every retry.
    await this.batch([
      { updateCells: { start: { sheetId: ids.Events, rowIndex, columnIndex: 1 }, rows: [{ values: cells([""]) }], fields: "userEnteredValue" } },
      { updateCells: { start: { sheetId: ids.Sessions, rowIndex: sessionEntry.rowIndex, columnIndex: 3 }, rows: [{ values: cells(this.summaryFormulas(event.sessionId), true) }], fields: "userEnteredValue" } }
    ]);
    const after = await this.read();
    const result = after.undos.get(event.id);
    if (!result || !sameEvent(result.event, event) || after.eventStoredSessionIds.get(event.id) !== "") throw new TrackerError("The undo has not been confirmed yet. Please retry.", "SAVE_UNCONFIRMED", 503);
    return result;
  }

  async completeSession(id: string, completedAt: string, intensity?: SessionIntensity): Promise<Session> {
    if (intensity !== undefined && !isSessionIntensity(intensity)) throw new TrackerError("Choose an intensity from 1 to 3 before saving your session.", "INVALID_RECORD");
    return this.withSessionLock(id, () => this.completeSessionUnlocked(id, completedAt, intensity));
  }

  private async completeSessionUnlocked(id: string, completedAt: string, intensity?: SessionIntensity): Promise<Session> {
    let current = await this.read();
    // A previous request may have saved its ledger entry but lost the connection
    // before clearing Events B. Repair those corrections before confirming totals,
    // even when a fresh client restored a session without its former undo queue.
    const unfinishedUndos = [...current.undos.values()].filter(undo => undo.event.sessionId === id && current.eventStoredSessionIds.get(undo.event.id) !== "");
    for (const undo of unfinishedUndos) await this.undoEventUnlocked(undo);
    if (unfinishedUndos.length) current = await this.read();
    const entry = current.sessions.get(id);
    this.assertNotDeleted(entry);
    if (!entry) throw new TrackerError("This session could not be found. Please retry.", "SESSION_NOT_FOUND", 404);
    if (entry.session.completedAt) return entry.session;
    const latestEvent = Math.max(Date.parse(entry.session.startedAt), ...entry.session.events.map((event) => Date.parse(event.recordedAt)));
    if (Date.parse(completedAt) < latestEvent) throw new TrackerError("The completion time is before a recorded movement. Please check your device’s clock.", "INVALID_RECORD");
    const ids = await this.schema();
    // Formula totals remain linked to Events, so a movement already in flight
    // from another tab cannot leave the spreadsheet summary with stale counts.
    await this.batch([{ updateCells: { start: { sheetId: ids.Sessions, rowIndex: entry.rowIndex, columnIndex: 2 }, rows: [{ values: cells([completedAt, ...this.summaryFormulas(id), intensity ?? ""], true) }], fields: "userEnteredValue" } }]);
    return this.getSession(id);
  }
}
