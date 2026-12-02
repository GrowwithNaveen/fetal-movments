import { getSheetsStore } from "@/lib/server/google-sheets";
import { failure, json, readJson } from "@/lib/server/http";
import { validateEvent, validateId } from "@/lib/server/validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const body = await readJson(request);
    const id = validateId((await context.params).id);
    return json({ event: await getSheetsStore().recordEvent(validateEvent(body, id)) });
  } catch (error) { return failure(error); }
}
