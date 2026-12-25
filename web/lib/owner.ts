// The owner account (Docs, Control room, test checkout, free-view switch). Matched by account id, not email (PT-9):
// an address can change, the id can't. Client-safe: the nav uses it to show owner links; the real gates are
// server-side (isOwner() in current-user.ts, and owner_uid() in the database, migration 0035).
export const OWNER_ID = "cbad69ae-e3a9-4584-9f72-fc52da237fc7";

// The owner's other accounts (a test sign-up and a family member's). Not owner for any gate; the Control room only
// uses this list to keep them out of the user counts and the funnel.
export const OWN_ACCOUNT_IDS = [OWNER_ID, "36665f5d-df0d-47f9-8163-873b9b1936d2", "c19805ad-713c-4d8b-a609-d5254fbd61fc"];

export const isOwnerUser = (user: { id?: string | null } | null | undefined) => !!user?.id && user.id === OWNER_ID;
