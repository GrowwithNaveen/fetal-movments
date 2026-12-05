export const AUTH_COOKIE_NAME = "movement-public-auth";

export function publicSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname))) return null;
    return { url: parsed.origin, key, project: parsed.host };
  } catch { return null; }
}

export function trustedRequestOrigin(requestUrl: string, host: string | null, siteUrl = process.env.NEXT_PUBLIC_SITE_URL): string {
  const request = new URL(requestUrl);
  // Next dev can normalize request.url to localhost. The actual Host is used
  // only after the same configured-origin/local-alias whitelist is applied.
  return trustedSiteOrigin(host ? `${request.protocol}//${host}` : requestUrl, siteUrl);
}

// Never trust forwarded hosts or arbitrary callback/next query parameters.
export function trustedSiteOrigin(requestUrl: string, siteUrl = process.env.NEXT_PUBLIC_SITE_URL): string {
  if (!siteUrl) throw new Error("Set the public app’s site URL before signing in.");
  const configured = new URL(siteUrl);
  const request = new URL(requestUrl);
  const loopback = (url: URL) => url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (configured.origin === request.origin && (configured.protocol === "https:" || loopback(configured))) return configured.origin;
  if (loopback(configured) && loopback(request) && configured.port === request.port) return request.origin;
  throw new Error("This address does not match the public app’s site URL.");
}
