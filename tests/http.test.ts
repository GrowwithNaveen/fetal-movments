import { describe, expect, it } from "vitest";
import { assertSameOrigin, readJson } from "../apps/personal/src/lib/server/http";

const rejected = expect.objectContaining({ code: "ORIGIN_REJECTED", status: 403 });

describe("same-origin save requests", () => {
  it("reads a browser request when Next normalizes its loopback URL to localhost", async () => {
    const request = new Request("http://localhost:3000/api/sessions", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json" },
      body: JSON.stringify({ id: "new-session" })
    });
    await expect(readJson(request)).resolves.toEqual({ id: "new-session" });
  });

  it.each([
    ["http://localhost:3000/api/sessions", "localhost:3000", "http://localhost:3000"],
    ["http://localhost:3000/api/sessions", "[::1]:3000", "http://[::1]:3000"],
    ["https://internal.example/api/sessions", "tracker.vercel.app", "https://tracker.vercel.app"],
    ["https://internal.example/api/sessions", "tracker.example:443", "https://tracker.example"],
    ["https://internal.example/api/sessions", "tracker.example:8443", "https://tracker.example:8443"]
  ])("accepts the incoming host and protocol for %s with Host %s", (url, host, origin) => {
    expect(() => assertSameOrigin(new Request(url, { headers: { host, origin } }))).not.toThrow();
  });

  it.each([
    ["http://localhost:3000/api/sessions", "127.0.0.1:3000", "http://localhost:3000"],
    ["https://tracker.example/api/sessions", "tracker.example", "https://elsewhere.example"],
    ["http://localhost:3000/api/sessions", "127.0.0.1:3000", "http://127.0.0.1:3001"],
    ["https://tracker.example/api/sessions", "tracker.example", "http://tracker.example"]
  ])("rejects a different browser origin for %s with Host %s", (url, host, origin) => {
    expect(() => assertSameOrigin(new Request(url, { headers: { host, origin } }))).toThrowError(rejected);
  });

  it.each([
    "null", "", "not-a-url", "https://user:password@tracker.example", "https://tracker.example/",
    "https://tracker.example/path", "https://tracker.example?query", "https://tracker.example#fragment",
    "https://tracker.example https://elsewhere.example", "data:text/plain,tracker.example"
  ])("rejects a malformed or opaque Origin: %s", (origin) => {
    const request = new Request("https://tracker.example/api/sessions", { headers: { host: "tracker.example", origin } });
    expect(() => assertSameOrigin(request)).toThrowError(rejected);
  });

  it.each(["tracker.example/path", "user@tracker.example", "tracker.example?query", "tracker.example#fragment", "tracker.example\\path", "tracker.example:invalid", "", "tracker .example"])("rejects an invalid Host: %s", (host) => {
    const request = new Request("https://tracker.example/api/sessions", { headers: { host, origin: "https://tracker.example" } });
    expect(() => assertSameOrigin(request)).toThrowError(rejected);
  });

  it.each([undefined, "https://tracker.example"])("rejects cross-site browser requests even with Origin %s", (origin) => {
    const headers: Record<string, string> = { host: "tracker.example", "sec-fetch-site": "cross-site" };
    if (origin !== undefined) headers.origin = origin;
    expect(() => assertSameOrigin(new Request("https://tracker.example/api/sessions", { headers }))).toThrowError(rejected);
  });

  it("does not trust forwarded host headers to authorize a different origin", () => {
    const headers = { host: "tracker.example", origin: "https://elsewhere.example", "x-forwarded-host": "elsewhere.example" };
    expect(() => assertSameOrigin(new Request("https://tracker.example/api/sessions", { headers }))).toThrowError(rejected);
    headers.origin = "https://tracker.example";
    expect(() => assertSameOrigin(new Request("https://tracker.example/api/sessions", { headers }))).not.toThrow();
  });

  it("uses the request URL only when Host is absent", () => {
    expect(() => assertSameOrigin(new Request("https://tracker.example/api/sessions", { headers: { origin: "https://tracker.example" } }))).not.toThrow();
    expect(() => assertSameOrigin(new Request("https://tracker.example/api/sessions", { headers: { origin: "https://elsewhere.example" } }))).toThrowError(rejected);
  });

  it("continues to allow non-browser clients without an Origin header", () => {
    expect(() => assertSameOrigin(new Request("https://tracker.example/api/sessions"))).not.toThrow();
  });
});
