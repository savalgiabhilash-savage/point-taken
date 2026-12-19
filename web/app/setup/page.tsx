import type { Metadata } from "next";
import { Setup } from "@/components/setup";
import { TourStart } from "@/components/tour";

export const metadata: Metadata = { title: "Set up", robots: { index: false } };

// First-time setup: team, interview, tour. ?step=tour starts the guided tour, signed in or not.
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  return (await searchParams).step === "tour" ? <TourStart /> : <Setup />;
}
