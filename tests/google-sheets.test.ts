import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizePrivateKey } from "../apps/personal/src/lib/server/private-key";
import { EVENT_HEADERS, SESSION_HEADERS, UNDO_HEADERS } from "../apps/personal/src/lib/server/sheets-store";

const { getAccessToken, jwtOptions } = vi.hoisted(() => ({ getAccessToken: vi.fn(), jwtOptions: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("google-auth-library", () => ({
  JWT: class {
    constructor(options: unknown) { jwtOptions(options); }
    getAccessToken = getAccessToken;
  }
}));

// A throwaway key generated for this test process; no environment files or
// real Google credentials are loaded and all network requests are mocked.
const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" }
});

describe("service-account private key normalization", () => {
  it.each([
    ["real newlines", privateKey],
    ["literal newline separators", privateKey.replace(/\n/g, "\\n")],
    ["Windows newlines", privateKey.replace(/\n/g, "\r\n")],
    ["surrounding whitespace", ` \n${privateKey}\t `],
    ["double-quoted escaped value", JSON.stringify(privateKey)],
    ["double-quoted multiline value", `"${privateKey}"`],
    ["single-quoted escaped value", `'${privateKey.replace(/\n/g, "\\n")}'`]
  ])("accepts %s", (_description, input) => {
    expect(normalizePrivateKey(input)).toBe(privateKey.trim());
  });

  it.each([
    ["malformed PEM", "-----BEGIN PRIVATE KEY-----\nnot-a-key\n-----END PRIVATE KEY-----"],
    ["nested quotes", `'"${privateKey}"'`],
    ["double-escaped newlines", privateKey.replace(/\n/g, "\\\\n")],
    ["mismatched quotes", `"${privateKey}'`]
  ])("rejects %s without exposing parser details", (_description, input) => {
    expect(() => normalizePrivateKey(input)).toThrowError(expect.objectContaining({ code: "CONFIGURATION_INVALID", status: 503 }));
    try { normalizePrivateKey(input); } catch (error) {
      expect((error as Error).message).not.toContain("not-a-key");
      expect((error as Error).message).not.toContain("BEGIN PRIVATE KEY");
    }
  });

  it("rejects a valid key that cannot sign the service account's RSA JWT", () => {
    const { privateKey: otherKey } = generateKeyPairSync("ed25519", {
      privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" }
    });
    expect(() => normalizePrivateKey(otherKey)).toThrowError(expect.objectContaining({ code: "CONFIGURATION_INVALID", status: 503 }));
  });
});

describe("Google Sheets connection failures", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL", "tracker@example.iam.gserviceaccount.com");
    vi.stubEnv("GOOGLE_PRIVATE_KEY", privateKey);
    vi.stubEnv("GOOGLE_SHEET_ID", "test-spreadsheet");
    getAccessToken.mockResolvedValue({ token: "test-access-token" });
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function listSessions() {
    const { getSheetsStore } = await import("../apps/personal/src/lib/server/google-sheets");
    return getSheetsStore().listSessions();
  }

  it("validates the key before constructing auth or calling Google", async () => {
    vi.stubEnv("GOOGLE_PRIVATE_KEY", "-----BEGIN PRIVATE KEY-----\nnot-a-key\n-----END PRIVATE KEY-----");
    await expect(listSessions()).rejects.toMatchObject({ code: "CONFIGURATION_INVALID", status: 503 });
    expect(jwtOptions).not.toHaveBeenCalled();
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes a normalized key to auth and reads sessions successfully", async () => {
    vi.stubEnv("GOOGLE_PRIVATE_KEY", JSON.stringify(privateKey));
    fetchMock
      .mockResolvedValueOnce(Response.json({ sheets: [{ properties: { sheetId: 1, title: "Sessions" } }, { properties: { sheetId: 2, title: "Events" } }, { properties: { sheetId: 3, title: "UndoEvents" } }] }))
      .mockResolvedValueOnce(Response.json({ valueRanges: [{ values: [SESSION_HEADERS] }, { values: [EVENT_HEADERS] }, { values: [UNDO_HEADERS] }] }))
      .mockResolvedValueOnce(Response.json({ valueRanges: [{ values: [SESSION_HEADERS] }, { values: [EVENT_HEADERS] }, { values: [UNDO_HEADERS] }] }));
    await expect(listSessions()).resolves.toEqual([]);
    expect(jwtOptions).toHaveBeenCalledWith(expect.objectContaining({ key: privateKey.trim() }));
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ headers: { Authorization: "Bearer test-access-token", "Content-Type": "application/json" }, cache: "no-store" }));
  });

  it("separates token acquisition failure without returning its raw exception", async () => {
    getAccessToken.mockRejectedValue(new Error("raw Google credentials and resource details"));
    await expect(listSessions()).rejects.toMatchObject({ code: "AUTHENTICATION_FAILED", status: 503 });
    await expect(listSessions()).rejects.not.toThrow("raw Google");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats a missing access token as authentication failure", async () => {
    getAccessToken.mockResolvedValue({ token: null });
    await expect(listSessions()).rejects.toMatchObject({ code: "AUTHENTICATION_FAILED", status: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("separates a network failure from credentials and timeouts", async () => {
    fetchMock.mockRejectedValue(new TypeError("raw request URL and network details"));
    await expect(listSessions()).rejects.toMatchObject({ code: "SHEET_NETWORK_ERROR", status: 503 });
    await expect(listSessions()).rejects.not.toThrow("raw request");
  });

  it.each(["TimeoutError", "AbortError"])("identifies a fetch %s as a timeout", async (name) => {
    fetchMock.mockRejectedValue(new DOMException("raw timeout details", name));
    await expect(listSessions()).rejects.toMatchObject({ code: "SHEET_TIMEOUT", status: 503 });
  });

  it("identifies a timeout while reading the response body", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: vi.fn().mockRejectedValue(new DOMException("raw body timeout details", "AbortError")) });
    await expect(listSessions()).rejects.toMatchObject({ code: "SHEET_TIMEOUT", status: 503 });
  });

  it.each([401, 403, 404, 429, 500])("keeps the safe Google HTTP %i error behavior", async (status) => {
    const readBody = vi.fn();
    fetchMock.mockResolvedValue({ ok: false, status, json: readBody });
    const code = status === 429 ? "SHEET_BUSY" : status === 500 ? "SHEET_UNAVAILABLE" : "SHEET_ACCESS_DENIED";
    await expect(listSessions()).rejects.toMatchObject({ code, status: 503 });
    expect(readBody).not.toHaveBeenCalled();
  });

  it("does not return an unreadable response body or parser exception", async () => {
    fetchMock.mockResolvedValue(new Response("raw Google response", { status: 200 }));
    await expect(listSessions()).rejects.toMatchObject({ code: "SHEET_UNAVAILABLE", status: 503 });
  });
});
