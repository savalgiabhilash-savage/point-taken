// The notification log (migration 0054): every push the worker sent, with what it was about, why, and the numbers
// (worker/fpl_worker/notify.py _notify). Read by the header bell, /notifications and /notifications/[id].

export type NotificationRow = {
  id: number;
  kind: "plan" | "deadline" | "confirm" | "flag" | "lineup" | "final" | "news" | "trial" | string;
  gw: number | null;
  title: string;
  body: string;
  detail: Record<string, unknown>;
  url: string | null;
  devices: number;
  created_at: string;
  read_at: string | null;
};

export const NOTIFICATION_COLS = "id, kind, gw, title, body, detail, url, devices, created_at, read_at";

export const KIND_LABEL: Record<string, string> = {
  plan: "Plan change",
  deadline: "Deadline",
  confirm: "Made your changes?",
  flag: "Player status",
  lineup: "Line-up risk",
  final: "Final hour",
  news: "News",
  trial: "Pro trial",
};

/** Where the "act on it" button of a notification goes, with a label. */
export function actionFor(n: Pick<NotificationRow, "kind" | "url">): { href: string; label: string } {
  const href = n.url || "/team";
  if (n.kind === "plan") return { href, label: "Open Transfers" };
  if (n.kind === "confirm") return { href, label: "Mark as done in FPL" };
  if (n.kind === "deadline") return { href, label: "Review my team" };
  if (n.kind === "trial") return { href, label: "See Pro" };
  if (n.kind === "lineup") return { href, label: "Open my team" };
  if (n.kind === "final") return { href, label: href === "/optimizer" ? "Open Transfers" : "Open my team" };
  return { href, label: "Open the news" };
}

/** The one-line reason shown under a notification in lists: the plan's first "why", else the body's first line. */
export function summary(n: Pick<NotificationRow, "detail" | "body">): string {
  const why = n.detail?.why;
  if (Array.isArray(why) && typeof why[0] === "string") return why[0];
  return n.body.replace(/^Why: /, "").split("\n")[0] ?? "";
}

/** Fired when notifications are marked read, so the bell's unread dot updates. */
export const READ_EVENT = "pt-notifications-read";
