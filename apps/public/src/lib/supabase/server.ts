import "server-only";

import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE_NAME, publicSupabaseConfig } from "./config";

export async function serverSupabase() {
  const config = publicSupabaseConfig();
  if (!config) return null;
  const jar = await cookies();
  // Proxy refreshes cookies before Server Component rendering. Components only read.
  return createServerClient(config.url, config.key, {
    cookieOptions: { name: AUTH_COOKIE_NAME }, cookies: { getAll: () => jar.getAll() },
  });
}

export function routeSupabase(request: NextRequest, response: NextResponse) {
  const config = publicSupabaseConfig();
  if (!config) throw new Error("Supabase isn’t configured yet.");
  response.headers.set("Cache-Control", "private, no-store");
  return createServerClient(config.url, config.key, {
    cookieOptions: { name: AUTH_COOKIE_NAME },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        values.forEach(({ name, value, options }) => {
          request.cookies.set(name, value); response.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  });
}
