"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { TrackerApp } from "@movement/ui/tracker-app";
import { ConfirmSessionAction } from "@movement/ui/confirm-session-action";
import { browserSupabase } from "@/lib/supabase/browser";
import { publicSupabaseConfig } from "@/lib/supabase/config";
import { accountStorageKeys, createAccountStore, createRpcTransport } from "@/lib/account-store";

export function AccountTracker({ userId, name }: { userId: string; name: string | null }) {
  const [signedIn, setSignedIn] = useState(true);
  const [signOutPrompt, setSignOutPrompt] = useState(false);
  const client = useMemo(() => browserSupabase(), []);
  const config = publicSupabaseConfig()!;
  const keys = accountStorageKeys(config.project, userId);
  const store = useMemo(() => createAccountStore(userId, {
    async identity() {
      const { data: { session }, error } = await client.auth.getSession();
      if (error || !session) return null;
      // Verify the exact token that will authorize this RPC. A new cookie from
      // another account cannot redirect a pending old-account upload.
      const { data: { user }, error: userError } = await client.auth.getUser(session.access_token);
      if (userError || !user) return null;
      return { userId: user.id, accessToken: session.access_token };
    },
    rpc: createRpcTransport(config.url, config.key),
  }), [client, config.url, config.key, userId]);

  useEffect(() => {
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      if (!session || session.user.id !== userId) { store.invalidate(); setSignedIn(false); }
    });
    return () => { subscription.unsubscribe(); };
  }, [client, store, userId]);

  async function signOut() {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw new Error("We couldn’t sign out just now. Your local session is still here; please retry.");
    store.invalidate();
    window.location.assign("/login");
  }

  if (!signedIn) return <main className="public-account"><div className="public-account-content"><h1>Your sign-in changed</h1><p>Any unfinished session stays on this device with its original account. Sign in to that account to continue.</p><Link href="/login" className="primary-button public-cta">Sign in</Link></div></main>;

  return <>
    <TrackerApp store={store} {...keys} banner={<aside className="demo-banner" aria-label="Account information">
      <div className="demo-toolbar"><Link href="/" prefetch={false}>← Home</Link><span className="demo-mode">Your account</span><button onClick={() => setSignOutPrompt(true)}>Sign out</button></div>
      <p>Completed sessions save privately to your account. Active movements stay on this device.</p>
    </aside>} copy={{
      greeting: name ? `Hi, ${name}!` : "Your movement tracker",
      summaryIntro: "Here’s your tracking summary.", savedMessage: "Session saved to your account",
      setupTitle: "Your account needs to reconnect.", setupActive: " Your local session is still here.", setupReady: " Sign in again to reconnect.",
    }} />
    {signOutPrompt && <ConfirmSessionAction title="Sign out of this device?" confirmLabel="Sign out" cancelLabel="Keep tracking" onCancel={() => setSignOutPrompt(false)} onConfirm={signOut}>
      <p>Unfinished sessions and uploads waiting to save stay in this browser for this account. Sign back in to continue them. Completed cloud history stays in your account.</p>
    </ConfirmSessionAction>}
  </>;
}
