export type UndoEntry =
  | { id: string; timestamp: number; label: string; kind: "rename"; from: string; to: string }
  | { id: string; timestamp: number; label: string; kind: "batch-rename"; pairs: { from: string; to: string }[] }
  | { id: string; timestamp: number; label: string; kind: "create"; paths: string[]; isDir: boolean }
  | { id: string; timestamp: number; label: string; kind: "move"; pairs: { from: string; to: string }[] }
  | { id: string; timestamp: number; label: string; kind: "copy"; created: string[] }
  | { id: string; timestamp: number; label: string; kind: "delete"; paths: string[] };

export type ActivityEntry = {
  id: string;
  timestamp: number;
  kind: string;
  title: string;
  detail: string;
  status: "success" | "cancelled" | "error";
  folder?: string;
  undoId?: string;
};

export function formatRelativeTime(timestamp: number, now = Date.now()) {
  const sec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (sec < 10) {
    return "just now";
  }
  if (sec < 60) {
    return `${sec}s ago`;
  }
  const min = Math.floor(sec / 60);
  if (min < 60) {
    return `${min}m ago`;
  }
  const hrs = Math.floor(min / 60);
  if (hrs < 24) {
    return `${hrs}h ago`;
  }
  return `${Math.floor(hrs / 24)}d ago`;
}
