import type { Metadata } from "next";
import { Setup } from "@/components/setup";

export const metadata: Metadata = { title: "Set up", robots: { index: false } };

// First-time setup: team, interview, tour. ?step=tour opens just the tour, signed in or not.
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  return <Setup tourOnly={(await searchParams).step === "tour"} />;
}
