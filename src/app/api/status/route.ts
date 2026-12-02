import { isConfigured } from "@/lib/server/google-sheets";
import { json } from "@/lib/server/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() { return json({ configured: isConfigured() }); }
