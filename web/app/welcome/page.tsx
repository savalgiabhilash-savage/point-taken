import type { Metadata } from "next";
import { Landing } from "@/components/landing/landing";
import { loadShowcase } from "@/lib/landing-data";
import { metadata as home } from "@/app/page";

// The landing page at its own address, shown whether or not you're signed in (/ sends signed-in users to the
// app). Canonical points at / so search engines treat the two as one page.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { ...home, alternates: { canonical: "/" } };

export default async function Welcome() {
  return <Landing showcase={await loadShowcase()} />;
}
