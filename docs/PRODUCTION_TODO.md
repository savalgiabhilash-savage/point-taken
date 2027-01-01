# Production to-do (from the knowledge base)

New production-readiness advice from saved posts lands here automatically (workers/prod_updates.py
in knowledge-app). Source of the standard: `docs/PRODUCTION_READINESS_FOR_VIBE_CODED_APPS.md`.

How Claude handles this file:
- `[ ]` pending review: tell the user about it, say whether it applies to this app and what the change
  would be. Build it only after the user approves it in the chat.
- After building and verifying it, change it to `[x]` and add the date and commit.
- If the user declines it, or it doesn't apply, change it to `[-]` and add the reason.

