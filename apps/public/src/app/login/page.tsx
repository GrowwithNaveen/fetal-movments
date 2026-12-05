import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Heart } from "lucide-react";
import { redirect } from "next/navigation";
import { publicSupabaseConfig } from "@/lib/supabase/config";
import { serverSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Sign in · Baby Movement Tracker" };
export const dynamic = "force-dynamic";
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const configured = !!publicSupabaseConfig();
  const client = await serverSupabase();
  if (client) {
    const { data: { user } } = await client.auth.getUser();
    if (user) redirect("/app");
  }
  const { error } = await searchParams;
  return <main className="public-account" id="public-main">
    <Link href="/" className="back-button"><ArrowLeft size={18} aria-hidden="true" />Home</Link>
    <div className="public-account-content view-enter">
      <Heart className="public-account-icon" size={34} strokeWidth={1.5} aria-hidden="true" />
      <span className="public-eyebrow">Your private history</span>
      <h1>Sign in to your tracker</h1>
      <p>Keep completed sessions, intensity and notes together across your devices. Movements stay on this device until you complete a session.</p>
      {error && <p className="account-error" role="alert">We couldn’t finish signing you in. Please try Google again in this browser.</p>}
      {configured ? <form action="/auth/sign-in" method="post"><button className="primary-button public-cta google-sign-in" type="submit"><GoogleMark />Continue with Google</button></form>
        : <p className="account-error" role="status">Account sign-in isn’t configured yet. You can still use the browser demo.</p>}
      <Link href="/demo" prefetch={false} className="account-demo-link">Try demo without signing in<ArrowRight size={17} aria-hidden="true" /></Link>
      <p className="account-note">Demo samples stay separate from your account.</p>
    </div>
  </main>;
}

function GoogleMark() {
  return <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-1.9 4.7-4.1 6.1v5.1h6.6c3.9-3.6 6.1-8.9 6.1-14.9Z"/><path fill="#34A853" d="M24 44c5.5 0 10.2-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3C9.2 39.4 16.1 44 24 44Z"/><path fill="#FBBC05" d="M12.6 27.5a12 12 0 0 1 0-7.6v-5.3H5.8a20 20 0 0 0 0 18.2l6.8-5.3Z"/><path fill="#EA4335" d="M24 11.9c3 0 5.6 1 7.6 3l5.7-5.7C33.8 5.9 29.4 4 24 4 16.1 4 9.2 8.6 5.8 15.2l6.8 5.3c1.6-4.9 6.1-8.6 11.4-8.6Z"/></svg>;
}
