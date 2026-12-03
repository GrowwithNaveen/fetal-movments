import { describe, expect, it } from "vitest";
import { SheetsStore, SESSION_HEADERS, INTENSITY_SESSION_HEADERS, LEGACY_SESSION_HEADERS, EVENT_HEADERS, LEGACY_EVENT_HEADERS, UNDO_HEADERS, type CellValue, type SheetTransport } from "../apps/personal/src/lib/server/sheets-store";
import { countMovements, QUADRANTS, type MovementEvent } from "../packages/tracker/src/types";
import { validateEvent, validateId, validateTimestamp, validateIntensity, validateUndo } from "../apps/personal/src/lib/server/validation";
import { createRecovery, requestCompletion, undoLastMovement, type Recovery } from "../packages/tracker/src/recovery";

type Tab = { id: number; rows: CellValue[][]; columnCount?: number };
class MemorySheets implements SheetTransport {
  tabs = new Map<string, Tab>([["Sessions", { id: 1, rows: [SESSION_HEADERS] }], ["Events", { id: 2, rows: [EVENT_HEADERS] }], ["UndoEvents", { id: 3, rows: [UNDO_HEADERS] }]]);
  batches: Record<string, unknown>[][] = [];
  loseNextAppendResponse = false;
  failNextUndoUpdate = false;

  async request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    if (method === "GET" && path.startsWith("?fields=")) return { sheets: Array.from(this.tabs, ([title, tab]) => ({ properties: { title, sheetId: tab.id, gridProperties: { columnCount: tab.columnCount ?? 26 } } })) } as T;
    if (method === "GET" && path.startsWith("/values:batchGet")) return { valueRanges: ["Sessions", "Events", "UndoEvents"].map((title) => ({ values: structuredClone(this.tabs.get(title)?.rows ?? []).map(row => { while (row.at(-1) === "") row.pop(); return row; }) })) } as T;
    if (method !== "POST" || path !== ":batchUpdate") throw new Error(`Unexpected ${method} ${path}`);
    const requests = (body as { requests: Record<string, unknown>[] }).requests;
    if (this.failNextUndoUpdate && requests.some(request => (request.updateCells as { start?: { sheetId: number; columnIndex: number } } | undefined)?.start?.sheetId === 2 && (request.updateCells as { start?: { columnIndex: number } }).start?.columnIndex === 1)) {
      this.failNextUndoUpdate = false;
      throw new Error("Undo update failed before commit");
    }
    const next = structuredClone(this.tabs);
    const tabById = (id: number) => {
      const tab = Array.from(next.values()).find((candidate) => candidate.id === id);
      if (!tab) throw new Error("Missing tab");
      return tab;
    };
    const valuesOf = (row: { values: { userEnteredValue: { stringValue?: string; numberValue?: number; formulaValue?: string } }[] }) => row.values.map(({ userEnteredValue: value }) => value.stringValue ?? value.numberValue ?? value.formulaValue ?? "");
    for (const request of requests) {
      if (request.addSheet) {
        const { properties } = request.addSheet as { properties: { title: string; gridProperties?: { columnCount?: number } } };
        if (next.has(properties.title)) throw new Error("Duplicate tab");
        next.set(properties.title, { id: next.size + 1, rows: [], columnCount: properties.gridProperties?.columnCount ?? 26 });
      } else if (request.appendDimension) {
        const append = request.appendDimension as { sheetId: number; dimension: string; length: number };
        if (append.dimension !== "COLUMNS") throw new Error("Unexpected dimension");
        const tab = tabById(append.sheetId);
        tab.columnCount = (tab.columnCount ?? 26) + append.length;
      } else if (request.updateCells) {
        const update = request.updateCells as { start: { sheetId: number; rowIndex: number; columnIndex: number }; rows: Parameters<typeof valuesOf>[0][] };
        const tab = tabById(update.start.sheetId);
        update.rows.forEach((row, offset) => {
          const index = update.start.rowIndex + offset;
          tab.rows[index] ??= [];
          valuesOf(row).forEach((value, column) => { tab.rows[index][update.start.columnIndex + column] = value; });
        });
      } else if (request.appendCells) {
        const append = request.appendCells as { sheetId: number; rows: Parameters<typeof valuesOf>[0][] };
        tabById(append.sheetId).rows.push(...append.rows.map(valuesOf));
      } else if (request.deleteDuplicates) {
        const dedup = request.deleteDuplicates as { range: { sheetId: number; startRowIndex: number } };
        const tab = tabById(dedup.range.sheetId);
        const seen = new Set<string>();
        tab.rows = tab.rows.filter((row, index) => {
          if (index < dedup.range.startRowIndex) return true;
          const id = String(row[0]).toLowerCase();
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
      } else throw new Error("Unexpected batch request");
    }
    this.tabs = next;
    this.batches.push(requests);
    if (this.loseNextAppendResponse && requests.some((request) => request.appendCells)) {
      this.loseNextAppendResponse = false;
      throw new Error("Connection lost after Google committed the atomic batch");
    }
    return {} as T;
  }
}

const id = "a9a4d1ad-832d-4faa-b5ef-30d9f11f978b";
const startedAt = "2026-01-01T10:00:00.000Z";
const event: MovementEvent = { id: "b9a4d1ad-832d-4faa-b5ef-30d9f11f978b", sessionId: id, type: "kick", quadrant: "upper_left", recordedAt: "2026-01-01T10:01:00.000Z" };

function recoveryWith41KicksAnd5Rotations(): Recovery {
  const events = Array.from({ length: 47 }, (_, index): MovementEvent => ({
    ...event, id: `00000000-0000-4000-8000-${(index + 1).toString(16).padStart(12, "0")}`,
    type: index >= 41 && index <= 45 ? "rotation" : "kick"
  }));
  return requestCompletion(undoLastMovement(createRecovery({ id, startedAt, completedAt: null, events }, true), "2026-01-01T10:02:00.000Z"), 2, "2026-01-01T10:03:00.000Z");
}

describe("atomic recovery of missing sessions", () => {
  it("does not let restoration deduplication remove pre-existing duplicate rows", async () => {
    const sheets = new MemorySheets();
    sheets.tabs.get("Events")!.rows.push([event.id, "another-session", "kick", "upper_left", event.recordedAt], [event.id, "another-session", "kick", "upper_left", event.recordedAt]);
    const before = structuredClone(sheets.tabs);
    await expect(new SheetsStore(sheets).restoreSession(recoveryWith41KicksAnd5Rotations())).rejects.toMatchObject({ code: "RECOVERY_CONFLICT" });
    expect(sheets.tabs).toEqual(before);
    expect(sheets.batches).toHaveLength(0);
  });
  it("restores 41 kicks, 5 rotations and the undo together, preserving unrelated records and the source backup", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    const otherId = "d9a4d1ad-832d-4faa-b5ef-30d9f11f978b";
    await store.createSession(otherId, startedAt);
    await store.recordEvent({ ...event, id: "e9a4d1ad-832d-4faa-b5ef-30d9f11f978b", sessionId: otherId });
    const other = await store.getSession(otherId);
    const recovery = recoveryWith41KicksAnd5Rotations();
    const original = JSON.stringify(recovery);
    const batchesBefore = sheets.batches.length;
    const preview = await store.previewRestore(recovery);
    expect(countMovements(preview.session.events)).toMatchObject({ kicks: 41, rotations: 5 });
    expect(sheets.batches).toHaveLength(batchesBefore);
    const restored = await store.restoreSession(recovery);
    expect(sheets.batches).toHaveLength(batchesBefore + 1);
    expect(countMovements(restored.events)).toMatchObject({ kicks: 41, rotations: 5 });
    expect(restored.events).toEqual(recovery.session.events);
    expect(restored.intensity).toBe(2);
    expect(restored.completedAt).toBeNull();
    expect(restored.undoneEventIds).toEqual(recovery.session.undoneEventIds);
    expect(await store.getSession(otherId)).toEqual(other);
    expect(JSON.stringify(recovery)).toBe(original);
    expect(sheets.tabs.get("UndoEvents")!.rows).toHaveLength(2);
    expect(sheets.tabs.get("Events")!.rows.find(row => row[0] === recovery.pendingUndos![0].event.id)?.[1]).toBe("");
    const completed = await store.completeSession(id, recovery.completionRequestedAt!, recovery.session.intensity!);
    expect(completed).toMatchObject({ intensity: 2, completedAt: recovery.completionRequestedAt });
  });

  it("retries a lost restoration acknowledgement without duplicating or reviving movements", async () => {
    const sheets = new MemorySheets();
    const recovery = recoveryWith41KicksAnd5Rotations();
    sheets.loseNextAppendResponse = true;
    await expect(new SheetsStore(sheets).restoreSession(recovery)).rejects.toThrow("Connection lost");
    expect(countMovements((await new SheetsStore(sheets).getSession(id)).events)).toMatchObject({ kicks: 41, rotations: 5 });
    const batches = sheets.batches.length;
    const restored = await new SheetsStore(sheets).restoreSession(recovery);
    expect(countMovements(restored.events)).toMatchObject({ kicks: 41, rotations: 5 });
    expect(sheets.batches).toHaveLength(batches);
    expect(sheets.tabs.get("Sessions")!.rows).toHaveLength(2);
    expect(sheets.tabs.get("Events")!.rows).toHaveLength(48);
    expect(sheets.tabs.get("UndoEvents")!.rows).toHaveLength(2);
  });

  it("preserves orphaned server events when only the parent row is missing", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    sheets.tabs.get("Sessions")!.rows = [SESSION_HEADERS];
    const recovered = await store.restoreSession(createRecovery({ id, startedAt, completedAt: null, events: [] }, true));
    expect(recovered.events).toEqual([event]);
    expect(sheets.tabs.get("Events")!.rows).toHaveLength(2);
  });

  it("rejects a conflicting movement before writing any restoration data", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt); await store.recordEvent({ ...event, type: "rotation" });
    sheets.tabs.get("Sessions")!.rows = [SESSION_HEADERS];
    const before = structuredClone(sheets.tabs);
    await expect(store.restoreSession(createRecovery({ id, startedAt, completedAt: null, events: [event] }, true))).rejects.toMatchObject({ code: "RECOVERY_CONFLICT" });
    expect(sheets.tabs).toEqual(before);
  });

  it("refuses to invent original payloads for previously acknowledged corrections", async () => {
    const sheets = new MemorySheets();
    const recovery = recoveryWith41KicksAnd5Rotations();
    recovery.session.undoneEventIds!.push("f9a4d1ad-832d-4faa-b5ef-30d9f11f978b");
    await expect(new SheetsStore(sheets).restoreSession(recovery)).rejects.toMatchObject({ code: "RECOVERY_NEEDS_REVIEW" });
    expect(sheets.batches).toHaveLength(0);
    expect(sheets.tabs.get("Sessions")!.rows).toHaveLength(1);
  });

  it("never adds missing records to a session completed elsewhere", async () => {
    const sheets = new MemorySheets(); const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt); await store.completeSession(id, "2026-01-01T10:04:00.000Z", 2);
    const before = structuredClone(sheets.tabs);
    await expect(store.restoreSession(recoveryWith41KicksAnd5Rotations())).rejects.toMatchObject({ code: "SESSION_COMPLETED" });
    expect(sheets.tabs).toEqual(before);
  });
});

describe("completion-only uploads and recoverable deletion", () => {
  it("saves center movements without shifting legacy totals, intensity, notes or deletion columns", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    const otherId = "d9a4d1ad-832d-4faa-b5ef-30d9f11f978b";
    await store.createSession(otherId, startedAt);
    await store.recordEvent({ ...event, id: "e9a4d1ad-832d-4faa-b5ef-30d9f11f978b", sessionId: otherId });
    await store.completeSession(otherId, "2026-01-01T10:02:00.000Z", 1);
    const originalRows = structuredClone(sheets.tabs);
    const movements: MovementEvent[] = [
      { ...event, quadrant: "center" },
      { ...event, id: "c9a4d1ad-832d-4faa-b5ef-30d9f11f978b", quadrant: "center", type: "rotation" }
    ];
    const queued = requestCompletion(createRecovery({ id, startedAt, completedAt: null, events: movements }), 2, "2026-01-01T10:03:00.000Z", "Center movements");
    const saved = await store.saveCompletedSession(queued);
    expect(countMovements(saved.events)).toMatchObject({ kicks: 1, rotations: 1, quadrants: { center: { kicks: 1, rotations: 1 } } });
    expect(saved.events).toEqual(movements);
    expect(await new SheetsStore(sheets).getSession(id)).toEqual(saved);
    const row = sheets.tabs.get("Sessions")!.rows.find(row => row[0] === id)!;
    expect(row[13]).toBe(2);
    expect(row[14]).toBe("Center movements");
    expect(row[15]).toBeUndefined();
    expect(row.slice(3, 13)).toHaveLength(10);
    expect(row[8]).toContain('"lower_right"');
    expect(row[9]).toContain('"rotation"');
    expect(row[12]).toContain('"lower_right"');
    expect(sheets.tabs.get("Sessions")!.rows[0]).toEqual(SESSION_HEADERS);
    for (const [name, tab] of originalRows) expect(sheets.tabs.get(name)!.rows.slice(0, tab.rows.length)).toEqual(tab.rows);
    expect(validateEvent(movements[0], id)).toEqual(movements[0]);
  });

  it("uploads the complete movements, corrections, notes and metadata in one batch without changing history", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    const otherId = "d9a4d1ad-832d-4faa-b5ef-30d9f11f978b";
    await store.createSession(otherId, startedAt);
    await store.recordEvent({ ...event, id: "e9a4d1ad-832d-4faa-b5ef-30d9f11f978b", sessionId: otherId });
    await store.completeSession(otherId, "2026-01-01T10:02:00.000Z", 1);
    const otherRows = [...sheets.tabs].map(([name, tab]) => [name, structuredClone(tab.rows)] as const);
    const recovery = recoveryWith41KicksAnd5Rotations();
    recovery.session.notes = '=IMPORTXML("example", "keep as text")';
    const original = JSON.stringify(recovery);
    const before = sheets.batches.length;
    const saved = await store.saveCompletedSession(recovery);
    expect(sheets.batches).toHaveLength(before + 1);
    expect(countMovements(saved.events)).toMatchObject({ kicks: 41, rotations: 5 });
    expect(saved).toMatchObject({ intensity: 2, completedAt: recovery.completionRequestedAt, notes: recovery.session.notes });
    expect(saved.events).toEqual(recovery.session.events);
    expect(JSON.stringify(recovery)).toBe(original);
    for (const [name, rows] of otherRows) expect(sheets.tabs.get(name)!.rows.slice(0, rows.length)).toEqual(rows);
    const append = sheets.batches.at(-1)!.find(request => (request.appendCells as { sheetId: number } | undefined)?.sheetId === 1) as { appendCells: { rows: { values: { userEnteredValue: Record<string, unknown> }[] }[] } };
    expect(append.appendCells.rows[0].values[14].userEnteredValue).toEqual({ stringValue: recovery.session.notes });
  });

  it("retries lost completion acknowledgements across instances without duplicate rows", async () => {
    const sheets = new MemorySheets();
    const recovery = recoveryWith41KicksAnd5Rotations();
    sheets.loseNextAppendResponse = true;
    await expect(new SheetsStore(sheets).saveCompletedSession(recovery)).rejects.toThrow("Connection lost");
    const before = structuredClone(sheets.tabs);
    const saved = await new SheetsStore(sheets).saveCompletedSession(recovery);
    expect(saved.completedAt).toBe(recovery.completionRequestedAt);
    expect(sheets.tabs).toEqual(before);
    await expect(new SheetsStore(sheets).saveCompletedSession({ ...recovery, session: { ...recovery.session, notes: "changed" } })).rejects.toMatchObject({ code: "RECOVERY_CONFLICT" });
    expect(sheets.tabs).toEqual(before);
  });

  it("upgrades the deployed 14-column sheet with trailing headers only", async () => {
    const sheets = new MemorySheets();
    const row = [id, startedAt, "2026-01-01T10:02:00.000Z", ...Array(10).fill("=original formula"), 2];
    sheets.tabs.set("Sessions", { id: 1, columnCount: 14, rows: [INTENSITY_SESSION_HEADERS.slice(), row] });
    const saved = await new SheetsStore(sheets).listSessions();
    expect(saved).toHaveLength(1);
    expect(saved[0].notes).toBeUndefined();
    expect(sheets.tabs.get("Sessions")!.rows).toEqual([SESSION_HEADERS, row]);
    expect(sheets.tabs.get("Sessions")!.columnCount).toBe(16);
  });

  it("resumes a legacy partial upload and preserves server-only movements", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    const remoteOnly = { ...event, id: "c9a4d1ad-832d-4faa-b5ef-30d9f11f978b", type: "rotation" as const };
    await store.recordEvent(remoteOnly);
    sheets.tabs.get("Sessions")!.rows[1][13] = 1;
    const recovery = requestCompletion(createRecovery({ id, startedAt, completedAt: null, events: [event] }, true), 2, "2026-01-01T10:05:00.000Z", "after dinner");
    const saved = await store.saveCompletedSession(recovery);
    expect(saved.events).toEqual([event, remoteOnly]);
    expect(saved.notes).toBe("after dinner");
  });

  it("deletes only the selected session from history and rejects delayed resurrection", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    const recovery = recoveryWith41KicksAnd5Rotations();
    await store.saveCompletedSession(recovery);
    const otherId = "d9a4d1ad-832d-4faa-b5ef-30d9f11f978b";
    await store.createSession(otherId, startedAt);
    await store.recordEvent({ ...event, id: "e9a4d1ad-832d-4faa-b5ef-30d9f11f978b", sessionId: otherId });
    const other = await store.getSession(otherId);
    const before = structuredClone(sheets.tabs);
    await store.deleteSession(id);
    expect((await store.listSessions()).map(session => session.id)).toEqual([otherId]);
    expect(await store.getSession(otherId)).toEqual(other);
    expect(sheets.tabs.get("Events")).toEqual(before.get("Events"));
    expect(sheets.tabs.get("UndoEvents")).toEqual(before.get("UndoEvents"));
    expect(sheets.tabs.get("Sessions")!.rows[1].slice(0, 15)).toEqual(before.get("Sessions")!.rows[1]);
    const after = structuredClone(sheets.tabs);
    await store.deleteSession(id);
    await expect(store.saveCompletedSession(recovery)).rejects.toMatchObject({ code: "SESSION_DELETED" });
    await expect(store.restoreSession(recovery)).rejects.toMatchObject({ code: "SESSION_DELETED" });
    await expect(store.createSession(id, startedAt)).rejects.toMatchObject({ code: "SESSION_DELETED" });
    expect(sheets.tabs).toEqual(after);
  });
});

describe("Google Sheets persistence", () => {
  it("initializes missing tabs with exact columns and keeps other tabs", async () => {
    const sheets = new MemorySheets();
    sheets.tabs = new Map([["Personal notes", { id: 8, rows: [["keep this"]] }]]);
    await new SheetsStore(sheets).listSessions();
    expect(sheets.tabs.get("Sessions")?.rows[0]).toEqual(SESSION_HEADERS);
    expect(sheets.tabs.get("Events")?.rows[0]).toEqual(EVENT_HEADERS);
    expect(sheets.tabs.get("UndoEvents")?.rows[0]).toEqual(UNDO_HEADERS);
    expect(sheets.tabs.get("Personal notes")?.rows).toEqual([["keep this"]]);
  });

  it("refuses incompatible headers without replacing data", async () => {
    const sheets = new MemorySheets();
    sheets.tabs.get("Sessions")!.rows = [["something else"], ["precious data"]];
    await expect(new SheetsStore(sheets).listSessions()).rejects.toMatchObject({ code: "SHEET_SCHEMA_INVALID" });
    expect(sheets.tabs.get("Sessions")?.rows[1]).toEqual(["precious data"]);
  });

  it("adds the intensity header and physical column to a legacy sheet without changing its rows", async () => {
    const sheets = new MemorySheets();
    const legacyRow: CellValue[] = [id, startedAt, "2026-01-01T10:02:00.000Z", ...Array(10).fill("=COUNTIFS(Events!B2:B,A2)")];
    sheets.tabs.set("Sessions", { id: 1, columnCount: 13, rows: [LEGACY_SESSION_HEADERS.slice(), legacyRow] });
    const eventsBefore = structuredClone(sheets.tabs.get("Events")!.rows);
    const sessions = await new SheetsStore(sheets).listSessions();
    expect(sheets.tabs.get("Sessions")?.columnCount).toBe(16);
    expect(sheets.tabs.get("Sessions")?.rows).toEqual([SESSION_HEADERS, legacyRow]);
    expect(sheets.tabs.get("Events")!.rows).toEqual(eventsBefore);
    expect(sessions[0].intensity).toBeUndefined();
    const updates = sheets.batches.flat().filter((request) => request.updateCells);
    expect(updates).toHaveLength(1);
    expect(updates[0].updateCells).toMatchObject({ start: { rowIndex: 0, columnIndex: 13 } });
  });

  it("refuses foreign intensity headers and unlabelled column data without modifying the sheet", async () => {
    for (const rows of [
      [[...LEGACY_SESSION_HEADERS, "private_notes"], [id, startedAt]],
      [LEGACY_SESSION_HEADERS.slice(), [id, startedAt, "", ...Array(10).fill(""), "keep this note"]],
      [[...SESSION_HEADERS, "private_notes"], [id, startedAt]]
    ]) {
      const sheets = new MemorySheets();
      sheets.tabs.get("Sessions")!.rows = rows;
      const before = structuredClone(sheets.tabs);
      await expect(new SheetsStore(sheets).listSessions()).rejects.toMatchObject({ code: "SHEET_SCHEMA_INVALID" });
      expect(sheets.tabs).toEqual(before);
      expect(sheets.batches).toHaveLength(0);
    }
  });

  it("persists numeric intensity with completion and keeps the first completed rating on retries", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    const completedAt = "2026-01-01T10:02:00.000Z";
    const summary = await store.completeSession(id, completedAt, 2);
    expect(summary.intensity).toBe(2);
    expect(sheets.tabs.get("Sessions")!.rows[1][13]).toBe(2);
    const retry = await new SheetsStore(sheets).completeSession(id, "2026-01-01T10:03:00.000Z", 3);
    expect(retry.completedAt).toBe(completedAt);
    expect(retry.intensity).toBe(2);
    expect((await new SheetsStore(sheets).listSessions())[0].intensity).toBe(2);
    expect(countMovements(summary.events).kicks).toBe(1);
  });

  it("rejects malformed stored intensity instead of silently changing it", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    sheets.tabs.get("Sessions")!.rows[1][13] = "3";
    await expect(store.getSession(id)).rejects.toMatchObject({ code: "SHEET_DATA_INVALID" });
    expect(sheets.tabs.get("Sessions")!.rows[1][13]).toBe("3");
  });

  it("adds an undo ledger without changing the five-column Events tab or its original movements", async () => {
    const sheets = new MemorySheets();
    sheets.tabs.delete("UndoEvents");
    const original = [event.id, id, event.type, event.quadrant, event.recordedAt];
    sheets.tabs.set("Events", { id: 2, columnCount: 5, rows: [LEGACY_EVENT_HEADERS.slice(), original] });
    sheets.tabs.get("Sessions")!.rows.push([id, startedAt]);
    const sessionsBefore = structuredClone(sheets.tabs.get("Sessions")!.rows);
    const sessions = await new SheetsStore(sheets).listSessions();
    expect(sessions[0].events).toEqual([event]);
    expect(sheets.tabs.get("Events")!.rows).toEqual([EVENT_HEADERS, original]);
    expect(sheets.tabs.get("Events")!.columnCount).toBe(5);
    expect(sheets.tabs.get("UndoEvents")!.rows).toEqual([UNDO_HEADERS]);
    expect(sheets.tabs.get("Sessions")!.rows).toEqual(sessionsBefore);
  });

  it("refuses foreign undo headings or unlabelled data without overwriting cells", async () => {
    for (const rows of [
      [[...LEGACY_EVENT_HEADERS, "private_notes"], [event.id, id, "kick", "upper_left", event.recordedAt]],
      [LEGACY_EVENT_HEADERS.slice(), [event.id, id, "kick", "upper_left", event.recordedAt, "keep this"]],
      [[...EVENT_HEADERS, "private_notes"], [event.id, id]]
    ]) {
      const sheets = new MemorySheets();
      sheets.tabs.get("Events")!.rows = rows;
      const before = structuredClone(sheets.tabs);
      await expect(new SheetsStore(sheets).listSessions()).rejects.toMatchObject({ code: "SHEET_SCHEMA_INVALID" });
      expect(sheets.tabs).toEqual(before);
      expect(sheets.batches).toHaveLength(0);
    }
  });

  it("undoes kicks and rotations in every quadrant while keeping original rows and excluding them from totals", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    const movements = QUADRANTS.flatMap((quadrant, index) => (["kick", "rotation"] as const).map((type, offset) => ({ ...event, id: `b9a4d1ad-832d-4faa-b5ef-${String(index * 2 + offset + 1).padStart(12, "0")}`, quadrant, type })));
    for (const movement of movements) await store.recordEvent(movement);
    expect(countMovements((await store.getSession(id)).events)).toMatchObject({ kicks: 5, rotations: 5 });
    for (const movement of movements) await store.undoEvent({ event: movement, undoneAt: "2026-01-01T10:02:00.000Z" });
    const session = await store.getSession(id);
    expect(session.events).toEqual([]);
    expect(session.undoneEventIds).toEqual(movements.map(movement => movement.id));
    expect(countMovements(session.events)).toMatchObject({ kicks: 0, rotations: 0 });
    expect(sheets.tabs.get("Events")!.rows).toHaveLength(11);
    expect(sheets.tabs.get("Events")!.rows.slice(1).every(row => row.length === 5 && row[1] === "")).toBe(true);
    expect(sheets.tabs.get("UndoEvents")!.rows).toHaveLength(11);
    expect(sheets.tabs.get("UndoEvents")!.rows.slice(1).every(row => row[1] === id && row[5] === "2026-01-01T10:02:00.000Z")).toBe(true);
    expect(sheets.tabs.get("Sessions")!.rows[1].slice(3, 13).every(formula => typeof formula === "string" && formula.includes(`Events!B2:B,"${id}"`) && !formula.includes("Events!F"))).toBe(true);
    // Event column positions and existing COUNTIFS ranges remain unchanged.
    expect(sheets.tabs.get("Events")!.rows[0]).toEqual(LEGACY_EVENT_HEADERS);
    expect(sheets.tabs.get("Events")!.rows.slice(1).filter(row => row[1] === id)).toHaveLength(0);
  });

  it("preserves the original undo time across retries, late original uploads, and fresh server instances", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    const undo = { event, undoneAt: "2026-01-01T10:02:00.000Z" };
    expect(await store.undoEvent(undo)).toEqual(undo);
    expect(await new SheetsStore(sheets).recordEvent(event)).toEqual(event);
    expect(await new SheetsStore(sheets).undoEvent({ event, undoneAt: "2026-01-01T10:03:00.000Z" })).toEqual(undo);
    expect((await store.getSession(id)).events).toEqual([]);
    expect(sheets.tabs.get("Events")!.rows).toHaveLength(2);
    expect(sheets.tabs.get("Events")!.rows[1][1]).toBe("");
    expect(sheets.tabs.get("UndoEvents")!.rows[1][5]).toBe(undo.undoneAt);
  });

  it("recovers a committed tombstone with a lost response and refreshes legacy totals on retry", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    sheets.tabs.get("Sessions")!.rows[1][3] = '=COUNTIFS(Events!B2:B,"legacy")';
    sheets.loseNextAppendResponse = true;
    const undo = { event, undoneAt: "2026-01-01T10:02:00.000Z" };
    await expect(store.undoEvent(undo)).rejects.toThrow("Connection lost");
    expect(await new SheetsStore(sheets).undoEvent(undo)).toEqual(undo);
    expect((await store.getSession(id)).events).toEqual([]);
    expect(sheets.tabs.get("Events")!.rows).toHaveLength(2);
    expect(sheets.tabs.get("Sessions")!.rows[1][3]).toContain(`Events!B2:B,"${id}"`);
  });

  it("finishes an undo whose upsert succeeded but marker/formula update failed", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    sheets.tabs.get("Sessions")!.rows[1][3] = '=COUNTIFS(Events!B2:B,"legacy")';
    sheets.failNextUndoUpdate = true;
    const undo = { event, undoneAt: "2026-01-01T10:02:00.000Z" };
    await expect(store.undoEvent(undo)).rejects.toThrow("Undo update failed");
    expect(sheets.tabs.get("Events")!.rows[1][1]).toBe("");
    expect(sheets.tabs.get("UndoEvents")!.rows[1][5]).toBe(undo.undoneAt);
    const fresh = new SheetsStore(sheets);
    expect(await fresh.undoEvent(undo)).toEqual(undo);
    await fresh.recordEvent({ ...event, id: "c9a4d1ad-832d-4faa-b5ef-30d9f11f978b" });
    const session = await fresh.getSession(id);
    expect(session.events.map(movement => movement.id)).toEqual(["c9a4d1ad-832d-4faa-b5ef-30d9f11f978b"]);
    expect(session.undoneEventIds).toEqual([event.id]);
    expect(sheets.tabs.get("Sessions")!.rows[1][3]).toContain(`Events!B2:B,"${id}"`);
  });

  it("canonicalizes a duplicate tombstone before a later append can deduplicate its row", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    const undo = { event, undoneAt: "2026-01-01T10:02:00.000Z" };
    sheets.tabs.get("UndoEvents")!.rows.push([event.id, id, event.type, event.quadrant, event.recordedAt, undo.undoneAt]);
    sheets.tabs.get("Events")!.rows.push([event.id, "", event.type, event.quadrant, event.recordedAt]);
    expect(await new SheetsStore(sheets).undoEvent(undo)).toEqual(undo);
    expect(sheets.tabs.get("Events")!.rows[1][1]).toBe("");
    await store.recordEvent({ ...event, id: "c9a4d1ad-832d-4faa-b5ef-30d9f11f978b" });
    expect(sheets.tabs.get("Events")!.rows.filter(row => row[0] === event.id)).toHaveLength(1);
    const session = await store.getSession(id);
    expect(session.events).not.toContainEqual(event);
    expect(session.undoneEventIds).toEqual([event.id]);
  });

  it("keeps an undo durable when independent servers receive the original and undo together", async () => {
    for (const undoFirst of [false, true]) {
      const sheets = new MemorySheets();
      const first = new SheetsStore(sheets);
      const second = new SheetsStore(sheets);
      await first.createSession(id, startedAt);
      const undo = { event, undoneAt: "2026-01-01T10:02:00.000Z" };
      if (undoFirst) await Promise.all([first.undoEvent(undo), second.recordEvent(event)]);
      else await Promise.all([first.recordEvent(event), second.undoEvent(undo)]);
      expect((await first.getSession(id)).events).toEqual([]);
      expect((await first.getSession(id)).undoneEventIds).toEqual([event.id]);
      expect(sheets.tabs.get("Events")!.rows).toHaveLength(2);
    }
  });

  it("does not change other records, session timestamps, or intensity when undoing", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    const otherId = "d9a4d1ad-832d-4faa-b5ef-30d9f11f978b";
    const other = { ...event, id: "e9a4d1ad-832d-4faa-b5ef-30d9f11f978b", sessionId: otherId };
    await store.createSession(otherId, startedAt);
    await store.recordEvent(other);
    const otherSessionBefore = structuredClone(sheets.tabs.get("Sessions")!.rows[2]);
    const otherEventBefore = structuredClone(sheets.tabs.get("Events")!.rows[2]);
    sheets.tabs.get("Sessions")!.rows[1][13] = 3;
    await store.undoEvent({ event, undoneAt: "2026-01-01T10:02:00.000Z" });
    expect(sheets.tabs.get("Sessions")!.rows[1].slice(0, 3)).toEqual([id, startedAt, ""]);
    expect(sheets.tabs.get("Sessions")!.rows[1][13]).toBe(3);
    expect(sheets.tabs.get("Sessions")!.rows[2]).toEqual(otherSessionBefore);
    expect(sheets.tabs.get("Events")!.rows[2]).toEqual(otherEventBefore);
  });

  it("repairs durable ledger corrections before completing or acknowledging an existing summary", async () => {
    for (const alreadyCompleted of [false, true]) {
      const sheets = new MemorySheets();
      const store = new SheetsStore(sheets);
      await store.createSession(id, startedAt);
      await store.recordEvent(event);
      const completedAt = "2026-01-01T10:03:00.000Z";
      if (alreadyCompleted) {
        sheets.tabs.get("Sessions")!.rows[1][2] = completedAt;
        sheets.tabs.get("Sessions")!.rows[1][13] = 2;
      }
      sheets.tabs.get("UndoEvents")!.rows.push([event.id, id, event.type, event.quadrant, event.recordedAt, "2026-01-01T10:02:00.000Z"]);
      // The ledger is durable, but an interrupted request left the old row active.
      expect(sheets.tabs.get("Events")!.rows[1][1]).toBe(id);
      const summary = await new SheetsStore(sheets).completeSession(id, "2026-01-01T10:04:00.000Z", 3);
      expect(summary.events).toEqual([]);
      expect(summary.undoneEventIds).toEqual([event.id]);
      expect(sheets.tabs.get("Events")!.rows[1][1]).toBe("");
      expect(summary.completedAt).toBe(alreadyCompleted ? completedAt : "2026-01-01T10:04:00.000Z");
      expect(summary.intensity).toBe(alreadyCompleted ? 2 : 3);
      expect(sheets.tabs.get("Events")!.rows.slice(1).filter(row => row[1] === id)).toHaveLength(0);
      expect(sheets.tabs.get("Sessions")!.rows[1][3]).toContain(`Events!B2:B,"${id}"`);
    }
  });

  it("rejects conflicts and new undo requests after completion, but acknowledges an already saved undo", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    const undoneAt = "2026-01-01T10:02:00.000Z";
    await expect(store.undoEvent({ event: { ...event, type: "rotation" }, undoneAt })).rejects.toMatchObject({ code: "ID_CONFLICT" });
    await expect(store.undoEvent({ event, undoneAt: startedAt })).rejects.toMatchObject({ code: "INVALID_RECORD" });
    await store.undoEvent({ event, undoneAt });
    await store.completeSession(id, "2026-01-01T10:03:00.000Z", 2);
    expect(await store.undoEvent({ event, undoneAt })).toEqual({ event, undoneAt });
    await expect(store.undoEvent({ event: { ...event, id: "c9a4d1ad-832d-4faa-b5ef-30d9f11f978b" }, undoneAt })).rejects.toMatchObject({ code: "SESSION_COMPLETED" });
    expect((await store.getSession(id)).intensity).toBe(2);
  });

  it("rejects malformed stored undo timestamps", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    for (const marker of ["invalid", 3, startedAt]) {
      sheets.tabs.get("UndoEvents")!.rows[1] = [event.id, id, event.type, event.quadrant, event.recordedAt, marker];
      await expect(store.getSession(id)).rejects.toMatchObject({ code: "SHEET_DATA_INVALID" });
    }
  });

  it("creates an independent session and uses formulas for persisted totals", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    expect(await store.createSession(id, startedAt)).toEqual({ id, startedAt, completedAt: null, events: [] });
    expect(sheets.tabs.get("Sessions")?.rows[1][3]).toContain("COUNTIFS");
    expect(sheets.tabs.get("Sessions")?.rows[1][5]).toContain('"upper_left"');
    const appendBatch = sheets.batches.find((batch) => batch.some((request) => request.appendCells));
    expect(appendBatch?.map((request) => Object.keys(request)[0])).toEqual(["appendCells", "deleteDuplicates"]);
  });

  it("retries a session creation without duplicate rows", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await Promise.all([store.createSession(id, startedAt), store.createSession(id, startedAt)]);
    expect(sheets.tabs.get("Sessions")?.rows).toHaveLength(2);
  });

  it("makes concurrent repeated event requests physically idempotent", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    // Independent stores model separate Vercel instances; their process-local
    // locks cannot make this test pass without the atomic Sheets deduplication.
    const otherServer = new SheetsStore(sheets);
    const thirdServer = new SheetsStore(sheets);
    await Promise.all([store.recordEvent(event), otherServer.recordEvent(event), thirdServer.recordEvent(event)]);
    expect(sheets.tabs.get("Events")?.rows).toHaveLength(2);
    expect(countMovements((await store.getSession(id)).events).kicks).toBe(1);
  });

  it("recovers a lost acknowledgement without writing the event twice", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    sheets.loseNextAppendResponse = true;
    await expect(store.recordEvent(event)).rejects.toThrow("Connection lost");
    expect(await store.recordEvent(event)).toEqual(event);
    expect(sheets.tabs.get("Events")?.rows).toHaveLength(2);
  });

  it("rejects a conflicting event UUID and keeps the original", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    await expect(store.recordEvent({ ...event, type: "rotation" })).rejects.toMatchObject({ code: "ID_CONFLICT" });
    expect((await store.getSession(id)).events).toEqual([event]);
  });

  it("completes a session, preserves totals and prevents new movements", async () => {
    const sheets = new MemorySheets();
    const store = new SheetsStore(sheets);
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    const completedAt = "2026-01-01T10:02:00.000Z";
    const summary = await store.completeSession(id, completedAt);
    expect(summary.completedAt).toBe(completedAt);
    expect(countMovements(summary.events).quadrants.upper_left.kicks).toBe(1);
    expect(await store.recordEvent(event)).toEqual(event);
    await expect(store.recordEvent({ ...event, id: "c9a4d1ad-832d-4faa-b5ef-30d9f11f978b" })).rejects.toMatchObject({ code: "SESSION_COMPLETED" });
    expect((await store.completeSession(id, "2026-01-01T10:03:00.000Z")).completedAt).toBe(completedAt);
  });

  it("starts a new session without modifying previous records and sorts newest first", async () => {
    const store = new SheetsStore(new MemorySheets());
    await store.createSession(id, startedAt);
    await store.recordEvent(event);
    await store.completeSession(id, "2026-01-01T10:02:00.000Z");
    const nextId = "d9a4d1ad-832d-4faa-b5ef-30d9f11f978b";
    await store.createSession(nextId, "2026-01-02T10:00:00.000Z");
    const sessions = await store.listSessions();
    expect(sessions.map((session) => session.id)).toEqual([nextId, id]);
    expect(sessions[1].events).toEqual([event]);
    expect(sessions[0].events).toEqual([]);
  });

  it("serializes same-instance event/completion requests and keeps the first completion", async () => {
    const store = new SheetsStore(new MemorySheets());
    await store.createSession(id, startedAt);
    const first = "2026-01-01T10:02:00.000Z";
    await Promise.all([
      store.recordEvent(event),
      store.completeSession(id, first),
      store.completeSession(id, "2026-01-01T10:03:00.000Z")
    ]);
    const session = await store.getSession(id);
    expect(session.completedAt).toBe(first);
    expect(session.events).toEqual([event]);
  });

  it("rejects invalid movement and completion chronology", async () => {
    const store = new SheetsStore(new MemorySheets());
    await store.createSession(id, startedAt);
    await expect(store.recordEvent({ ...event, recordedAt: "2025-12-31T10:00:00.000Z" })).rejects.toMatchObject({ code: "INVALID_RECORD" });
    await store.recordEvent(event);
    await expect(store.completeSession(id, startedAt)).rejects.toMatchObject({ code: "INVALID_RECORD" });
  });
});

describe("record validation", () => {
  it("validates the undo movement, route identity, and chronology", () => {
    const undo = { event, undoneAt: "2026-01-01T10:02:00Z" };
    expect(validateUndo(undo, id, event.id)).toEqual({ event, undoneAt: "2026-01-01T10:02:00.000Z" });
    for (const value of [null, {}, { event }, { event, undoneAt: startedAt }, { event: { ...event, type: "other" }, undoneAt: undo.undoneAt }]) expect(() => validateUndo(value, id, event.id)).toThrow();
    expect(() => validateUndo(undo, "d9a4d1ad-832d-4faa-b5ef-30d9f11f978b", event.id)).toThrow();
    expect(() => validateUndo(undo, id, "c9a4d1ad-832d-4faa-b5ef-30d9f11f978b")).toThrow();
  });
  it("accepts only numeric intensity levels and permits missing values for legacy retries", async () => {
    for (const value of [1, 2, 3] as const) expect(validateIntensity(value)).toBe(value);
    expect(validateIntensity(undefined)).toBeUndefined();
    const store = new SheetsStore(new MemorySheets());
    for (const value of [null, 0, 4, 1.5, "1", "3", true, {}, []]) {
      expect(() => validateIntensity(value)).toThrow();
      await expect(store.completeSession(id, startedAt, value as never)).rejects.toMatchObject({ code: "INVALID_RECORD" });
    }
  });
  it("normalizes UUIDs and dates and rejects malicious identifiers", () => {
    expect(validateId(id.toUpperCase())).toBe(id);
    expect(validateTimestamp("2026-01-01T10:00:00Z")).toBe(startedAt);
    expect(() => validateId('=IMPORTDATA("https://example.com")')).toThrow();
    expect(() => validateTimestamp("2099-01-01T00:00:00.000Z")).toThrow();
    expect(() => validateTimestamp("2026-02-30T00:00:00.000Z")).toThrow();
  });
  it("rejects unsupported movements and quadrant/session mismatches", () => {
    expect(validateEvent(event, id)).toEqual(event);
    expect(() => validateEvent({ ...event, type: "health_check" }, id)).toThrow();
    expect(() => validateEvent({ ...event, quadrant: "centre" }, id)).toThrow();
    expect(() => validateEvent(event, "d9a4d1ad-832d-4faa-b5ef-30d9f11f978b")).toThrow();
  });
});
