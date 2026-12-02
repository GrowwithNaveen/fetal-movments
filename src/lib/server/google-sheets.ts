import "server-only";
import { JWT } from "google-auth-library";
import { TrackerError } from "./errors";
import { SheetsStore, type SheetTransport } from "./sheets-store";

export function isConfigured(): boolean {
  return Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() && process.env.GOOGLE_PRIVATE_KEY?.trim() && process.env.GOOGLE_SHEET_ID?.trim());
}

class GoogleSheetsTransport implements SheetTransport {
  private readonly auth: JWT;
  private readonly baseUrl: string;
  constructor() {
    if (!isConfigured()) throw new TrackerError("Google Sheets isn’t connected yet. Your pending movements will stay on this device until it is ready.", "NOT_CONFIGURED", 503);
    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL!.trim();
    const key = process.env.GOOGLE_PRIVATE_KEY!.trim().replace(/\\n/g, "\n");
    const sheetId = process.env.GOOGLE_SHEET_ID!.trim();
    if (!/^[A-Za-z0-9_-]+$/.test(sheetId) || !email.includes("@") || !key.includes("BEGIN PRIVATE KEY")) {
      throw new TrackerError("The Google Sheets connection needs attention. Please check the setup guide.", "CONFIGURATION_INVALID", 503);
    }
    this.auth = new JWT({ email, key, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
    this.baseUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}`;
  }

  async request<T>(path: string, method: "GET" | "POST" = "GET", body?: unknown): Promise<T> {
    try {
      const { token } = await this.auth.getAccessToken();
      if (!token) throw new TrackerError("Google Sheets could not be reached. Please check the connection setup.", "SHEET_UNAVAILABLE", 503);
      const response = await fetch(this.baseUrl + path, {
        method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(12_000)
      });
      if (!response.ok) {
        // Never return Google error bodies: they can contain resource IDs or
        // credential details. Failed mutations remain in the browser outbox.
        if (response.status === 429) throw new TrackerError("Google Sheets is busy. Your pending movements are kept on this device; please retry shortly.", "SHEET_BUSY", 503);
        if (response.status === 401 || response.status === 403 || response.status === 404) throw new TrackerError("Google Sheets needs permission to connect. Please check that the spreadsheet is shared with the service account.", "SHEET_ACCESS_DENIED", 503);
        throw new TrackerError("Google Sheets could not confirm this request. Your pending movements are kept on this device; please retry.", "SHEET_UNAVAILABLE", 503);
      }
      return await response.json() as T;
    } catch (error) {
      if (error instanceof TrackerError) throw error;
      throw new TrackerError("Google Sheets is taking a little longer to respond. Your pending movements are kept on this device; please retry.", "SHEET_UNAVAILABLE", 503);
    }
  }
}

let store: SheetsStore | undefined;
export function getSheetsStore(): SheetsStore {
  if (!store) store = new SheetsStore(new GoogleSheetsTransport());
  return store;
}
