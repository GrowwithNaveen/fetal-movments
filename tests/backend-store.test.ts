import { describe, expect, it } from "vitest";
import { SheetsStore, SESSION_HEADERS, LEGACY_SESSION_HEADERS, EVENT_HEADERS, type CellValue, type SheetTransport } from "../src/lib/server/sheets-store";
import { countMovements, type MovementEvent } from "../src/lib/types";
import { validateEvent, validateId, validateTimestamp, validateIntensity } from "../src/lib/server/validation";

type Tab = { id: number; rows: CellValue[][]; columnCount?: number };
class MemorySheets implements SheetTransport {
  tabs = new Map<string, Tab>([["Sessions", { id: 1, rows: [SESSION_HEADERS] }], ["Events", { id: 2, rows: [EVENT_HEADERS] }]]);
  batches: Record<string, unknown>[][] = [];
  loseNextAppendResponse = false;

  async request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    if (method === "GET" && path.startsWith("?fields=")) return { sheets: Array.from(this.tabs, ([title, tab]) => ({ properties: { title, sheetId: tab.id, gridProperties: { columnCount: tab.columnCount ?? 26 } } })) } as T;
    if (method === "GET" && path.startsWith("/values:batchGet")) return { valueRanges: ["Sessions", "Events"].map((title) => ({ values: structuredClone(this.tabs.get(title)?.rows ?? []) })) } as T;
    if (method !== "POST" || path !== ":batchUpdate") throw new Error(`Unexpected ${method} ${path}`);
    const requests = (body as { requests: Record<string, unknown>[] }).requests;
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

describe("Google Sheets persistence", () => {
  it("initializes missing tabs with exact columns and keeps other tabs", async () => {
    const sheets = new MemorySheets();
    sheets.tabs = new Map([["Personal notes", { id: 8, rows: [["keep this"]] }]]);
    await new SheetsStore(sheets).listSessions();
    expect(sheets.tabs.get("Sessions")?.rows[0]).toEqual(SESSION_HEADERS);
    expect(sheets.tabs.get("Events")?.rows[0]).toEqual(EVENT_HEADERS);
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
    expect(sheets.tabs.get("Sessions")?.columnCount).toBe(14);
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
