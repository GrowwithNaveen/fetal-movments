import { getSheetsStore } from "@/lib/server/google-sheets";
import { failure, json, readJson } from "@/lib/server/http";
import { validateId, validateTimestamp } from "@/lib/server/validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  try { return json({ sessions: await getSheetsStore().listSessions() }); } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    return json({ session: await getSheetsStore().createSession(validateId(body.id), validateTimestamp(body.startedAt)) });
  } catch (error) { return failure(error); }
}
