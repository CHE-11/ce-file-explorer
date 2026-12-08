import { formatAge, formatDateTime } from "../../lib/format";

/** How long ago a file changed, colored by how recent it is. */
export function AgeCell({ id, modified, now }: { id: string; modified: number; now: number }) {
  const age = formatAge(modified, now);
  return (
    <span id={id} title={formatDateTime(modified)} className={`truncate tabular-nums age-${age.band}`}>
      {age.text}
    </span>
  );
}
