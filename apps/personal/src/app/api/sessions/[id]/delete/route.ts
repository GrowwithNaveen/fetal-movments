import { getSheetsStore } from "@/lib/server/google-sheets";
import { failure, json, readJson } from "@/lib/server/http";
import { validateId } from "@/lib/server/validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await readJson(request);
    await getSheetsStore().deleteSession(validateId((await params).id));
    return json({ deleted: true });
  } catch (error) { return failure(error); }
}
