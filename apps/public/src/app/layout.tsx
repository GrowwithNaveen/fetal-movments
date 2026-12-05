import type { Metadata, Viewport } from "next";
import "@movement/ui/fonts.css";
import "@movement/ui/styles.css";
import "./demo.css";

export const metadata: Metadata = {
  title: "Baby Movement Tracker · Demo",
  description: "Try recording kicks and rotations with a simple, interactive movement tracker.",
  robots: { index: false, follow: false },
  openGraph: { title: "Baby Movement Tracker · Demo", description: "Try recording kicks, rotations and session notes. No account needed.", type: "website" },
  other: { "page-type": "software", "site-kind": "software" }
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#FCF8F2" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-type="software"><body>{children}</body></html>;
}
