import type { Metadata, Viewport } from "next";
import "@fontsource/nunito/latin-400.css";
import "@fontsource/nunito/latin-600.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/nunito/latin-800.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Baby Movement Tracker · For Sowmya",
  description: "A little place for Sowmya to keep a personal record of her baby’s kicks and rotations.",
  robots: { index: false, follow: false },
  openGraph: { title: "Baby Movement Tracker", description: "Little movements, one moment at a time.", type: "website" }
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#FCF8F2" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-type="software"><body>{children}</body></html>;
}
