import { NextResponse, type NextRequest } from "next/server";
import { publicSupabaseConfig, trustedRequestOrigin } from "@/lib/supabase/config";
import { routeSupabase } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  let origin: string;
  try { origin = trustedRequestOrigin(request.url, request.headers.get("host")); }
  catch { return new NextResponse("This app address isn’t configured for sign-in.", { status: 400, headers: { "Cache-Control": "no-store" } }); }
  if (request.headers.get("origin") !== origin) return new NextResponse("Please start sign-in from this app.", { status: 403 });
  const response = NextResponse.redirect(new URL("/app", origin), 303);
  try {
    const client = routeSupabase(request, response);
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "google", options: {
        redirectTo: `${origin}/auth/callback`, skipBrowserRedirect: true, queryParams: { prompt: "select_account" },
      },
    });
    if (error || !data.url || new URL(data.url).origin !== publicSupabaseConfig()?.url) throw new Error("Sign-in unavailable");
    response.headers.set("Location", data.url);
    return response;
  } catch {
    response.headers.set("Location", `${origin}/login?error=sign-in`);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
