import { ArrowUpRight, GitFork, Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { FsEntry } from "../../../../types/explorer";
import { cn } from "../../lib/cn";
import { hardLinks } from "../../lib/fs-client";
import { isArchiveVirtualPath } from "../../lib/paths";

const badges = {
  symlink: { Icon: ArrowUpRight, label: "Symbolic link", color: "text-sky-400" },
  junction: { Icon: GitFork, label: "Directory junction", color: "text-amber-400" },
  hardlink: { Icon: Link2, label: "Hard link", color: "text-emerald-400" },
};

// Batch mounted rows across panes and drop requests that scroll out of view.
type Probe = { path: string; report: (linked: boolean) => void };
const pending = new Set<Probe>();
let scheduled = false;

async function flush() {
  scheduled = false;
  const batch = [...pending];
  pending.clear();
  if (!batch.length) return;
  const paths = [...new Set(batch.map(({ path }) => path))];
  const linked = new Set(await hardLinks(paths).catch(() => []));
  for (const probe of batch) probe.report(linked.has(probe.path));
}

export function LinkBadge({ id, entry, tile }: { id: string; entry: FsEntry; tile?: boolean }) {
  const [linkedEntry, setLinkedEntry] = useState<FsEntry>();
  useEffect(() => {
    if (entry.isDir || entry.link || entry.cloudOnly || isArchiveVirtualPath(entry.path)) return;
    let active = true;
    const probe = {
      path: entry.path,
      report(linked: boolean) {
        if (active) setLinkedEntry(linked ? entry : undefined);
      },
    };
    pending.add(probe);
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
    return () => {
      active = false;
      pending.delete(probe);
    };
  }, [entry]);

  const kind = entry.linkKind ?? (linkedEntry === entry ? "hardlink" : undefined);
  if (!kind) return null;
  const { Icon, label, color } = badges[kind];
  return (
    <span
      id={id}
      role="img"
      aria-label={label}
      title={label}
      className={cn("flex shrink-0", color, tile && "absolute bottom-0 left-0 rounded bg-zinc-950/90 p-0.5")}
    >
      <Icon id={`${id}-icon`} className={tile ? "size-5" : "size-4"} strokeWidth={2.5} aria-hidden="true" />
    </span>
  );
}
