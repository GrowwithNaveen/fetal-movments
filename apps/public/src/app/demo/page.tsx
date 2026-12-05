import type { Metadata } from "next";
import { DemoTracker } from "@/components/demo-tracker";

export const metadata: Metadata = { title: "Try the demo · Baby Movement Tracker" };
export default function DemoPage() { return <DemoTracker />; }
