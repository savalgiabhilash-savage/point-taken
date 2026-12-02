import { redirect } from "next/navigation";

// Ask AI moved to the chat bubble on every screen (components/ask-bubble.tsx); old links open it on My Team.
export default function AssistantPage() {
  redirect("/team?ask=1");
}
