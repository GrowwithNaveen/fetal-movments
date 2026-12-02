import { getSheetsStore } from "@/lib/server/google-sheets";
import { failure, json, readJson } from "@/lib/server/http";
import { validateId, validateUndo } from "@/lib/server/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string; eventId: string }> }) {
  try {
    const body = await readJson(request);
    const params = await context.params;
    const undo = validateUndo(body, validateId(params.id), validateId(params.eventId));
    return json({ undo: await getSheetsStore().undoEvent(undo) });
  } catch (error) { return failure(error); }
}
