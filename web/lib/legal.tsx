import { PageHeader } from "@/components/shell";

// Shared bits for the Terms, Privacy and Refund pages (required by the payment provider). Drafts: the owner reviews
// them; they are not legal advice. CONTACT is the one support address shown on all three.
export const CONTACT = "savalgiabhilash@gmail.com";
export const UPDATED = "5 December 2026";

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-8">
      <PageHeader title={title} />
      <div className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-5 text-sm leading-relaxed [&_h2]:mt-2 [&_h2]:font-semibold [&_li]:ml-4 [&_li]:list-disc">
        {children}
        <p className="text-xs text-muted-foreground">Last updated {UPDATED}. Questions: {CONTACT}</p>
      </div>
    </main>
  );
}
