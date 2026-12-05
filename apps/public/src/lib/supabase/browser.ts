"use client";

import { createBrowserClient } from "@supabase/ssr";
import { AUTH_COOKIE_NAME, publicSupabaseConfig } from "./config";

export function browserSupabase() {
  const config = publicSupabaseConfig();
  if (!config) throw new Error("Supabase isn’t configured for this public app yet.");
  return createBrowserClient(config.url, config.key, { cookieOptions: { name: AUTH_COOKIE_NAME } });
}
