import { redirect } from "next/navigation";
import { serverSupabase } from "@/lib/supabase/server";
import { AccountTracker } from "@/components/account-tracker";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Your tracker · Baby Movement Tracker", description: "Your private movement sessions, intensity and notes." };
export const dynamic = "force-dynamic";
export default async function AccountPage() {
  const client = await serverSupabase();
  if (!client) redirect("/login");
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect("/login");
  const name = typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name.split(" ")[0].slice(0, 40) : null;
  return <AccountTracker userId={user.id} name={name} />;
}
