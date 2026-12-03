import { getSheetsStore } from "@/lib/server/google-sheets";
import { failure, json, readJson } from "@/lib/server/http";
import { validateCompletedUpload, validateId } from "@/lib/server/validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = validateId((await params).id);
    return json({ session: await getSheetsStore().saveCompletedSession(validateCompletedUpload(await readJson(request, 512_000), id)) });
  } catch (error) { return failure(error); }
}
