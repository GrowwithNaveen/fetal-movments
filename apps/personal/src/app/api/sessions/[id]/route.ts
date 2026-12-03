import { getSheetsStore } from "@/lib/server/google-sheets";
import { failure, json } from "@/lib/server/http";
import { validateId } from "@/lib/server/validation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try { return json({ session: await getSheetsStore().getSession(validateId((await context.params).id)) }); } catch (error) { return failure(error); }
}
