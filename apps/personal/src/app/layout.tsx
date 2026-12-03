import type { Metadata, Viewport } from "next";
import "@movement/ui/fonts.css";
import "@movement/ui/styles.css";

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
