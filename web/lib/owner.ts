// The owner account (Docs, Control room, test checkout, free-view switch). Matched by account id, not email (PT-9):
// an address can change, the id can't. Client-safe: the nav uses it to show owner links; the real gates are
// server-side (isOwner() in current-user.ts, and owner_uid() in the database, migration 0035).
export const OWNER_ID = "cbad69ae-e3a9-4584-9f72-fc52da237fc7";

// The owner's other accounts (test sign-ups). Not owner for any gate; the Control room only uses this list to
// keep the owner's own accounts out of the user counts and the funnel.
export const OWN_ACCOUNT_IDS = [OWNER_ID, "36665f5d-df0d-47f9-8163-873b9b1936d2"];

export const isOwnerUser = (user: { id?: string | null } | null | undefined) => !!user?.id && user.id === OWNER_ID;
