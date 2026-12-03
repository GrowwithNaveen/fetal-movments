import { NextResponse } from "next/server";
import { TrackerError } from "./errors";

const headers = { "Cache-Control": "no-store, max-age=0", Pragma: "no-cache" };
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers });
}
export function failure(error: unknown) {
  if (error instanceof TrackerError) return json({ error: error.message, code: error.code }, error.status);
  return json({ error: "Something interrupted the connection. Your pending movements are kept on this device. Please retry.", code: "REQUEST_FAILED" }, 503);
}
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") throw new TrackerError("Please open the tracker directly to save a movement.", "ORIGIN_REJECTED", 403);
  if (origin === null) return;
  let allowed = false;
  try {
    const requestUrl = new URL(request.url);
    const host = request.headers.get("host");
    if (host !== null && (!host || /[\s\\/?#@]/.test(host))) throw new Error("Invalid host");
    // Next.js may normalize a loopback request URL to localhost; Host retains the browser's address.
    const destination = host === null ? requestUrl : new URL(`${requestUrl.protocol}//${host}`);
    const source = new URL(origin);
    allowed = (source.protocol === "http:" || source.protocol === "https:")
      && source.origin === origin && source.origin === destination.origin;
  } catch { /* rejected below */ }
  if (!allowed) throw new TrackerError("Please open the tracker directly to save a movement.", "ORIGIN_REJECTED", 403);
}
export async function readJson(request: Request, maxLength = 4096): Promise<Record<string, unknown>> {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.includes("application/json")) throw new TrackerError("This request could not be read. Please retry.", "INVALID_REQUEST", 400);
  const raw = await request.text();
  if (raw.length > maxLength) throw new TrackerError("This request is too large. Please retry.", "INVALID_REQUEST", 413);
  try {
    const result = JSON.parse(raw);
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error();
    return result;
  } catch {
    throw new TrackerError("This request could not be read. Please retry.", "INVALID_REQUEST", 400);
  }
}
