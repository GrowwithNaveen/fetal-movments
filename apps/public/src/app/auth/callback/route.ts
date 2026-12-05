import { NextResponse, type NextRequest } from "next/server";
import { trustedRequestOrigin } from "@/lib/supabase/config";
import { routeSupabase } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  let origin: string;
  try { origin = trustedRequestOrigin(request.url, request.headers.get("host")); }
  catch { return new NextResponse("This sign-in address isn’t configured.", { status: 400, headers: { "Cache-Control": "no-store" } }); }
  const response = NextResponse.redirect(new URL("/login?error=callback", origin));
  response.headers.set("Cache-Control", "private, no-store");
  const code = request.nextUrl.searchParams.get("code");
  if (!code || request.nextUrl.searchParams.has("error")) return response;
  try {
    const client = routeSupabase(request, response);
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (error) return response;
    const { data: { user } } = await client.auth.getUser();
    if (user) response.headers.set("Location", `${origin}/app`);
  } catch { /* Never reflect provider errors, codes or tokens into the page. */ }
  return response;
}
