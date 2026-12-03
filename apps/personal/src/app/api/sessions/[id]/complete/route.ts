import { getSheetsStore } from "@/lib/server/google-sheets";
import { failure, json, readJson } from "@/lib/server/http";
import { validateId, validateTimestamp, validateIntensity } from "@/lib/server/validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const body = await readJson(request);
    return json({ session: await getSheetsStore().completeSession(validateId((await context.params).id), validateTimestamp(body.completedAt), validateIntensity(body.intensity)) });
  } catch (error) { return failure(error); }
}
