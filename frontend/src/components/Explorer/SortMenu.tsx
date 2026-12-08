import { ArrowUpDown, Check, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import type { GroupBy, SortKey, SortState } from "../../../../types/explorer";
import { cn } from "../../lib/cn";

type SortChoice = { id: string; label: string; sort: SortState };

const SORT_GROUPS: SortChoice[][] = [
  [
    { id: "name-asc", label: "Name (A-Z)", sort: { key: "name", descending: false } },
    { id: "name-desc", label: "Name (Z-A)", sort: { key: "name", descending: true } },
    { id: "type-asc", label: "Type (A-Z)", sort: { key: "extension", descending: false } },
    { id: "type-desc", label: "Type (Z-A)", sort: { key: "extension", descending: true } },
    { id: "modified-desc", label: "Date modified (Newest first)", sort: { key: "modified", descending: true } },
    { id: "modified-asc", label: "Date modified (Oldest first)", sort: { key: "modified", descending: false } },
    { id: "created-desc", label: "Date created (Newest first)", sort: { key: "created", descending: true } },
    { id: "created-asc", label: "Date created (Oldest first)", sort: { key: "created", descending: false } },
    { id: "size-asc", label: "Size (Smallest first)", sort: { key: "size", descending: false } },
    { id: "size-desc", label: "Size (Largest first)", sort: { key: "size", descending: true } },
  ],
  [
    { id: "attributes-asc", label: "Attributes (A-Z)", sort: { key: "attributes", descending: false } },
    { id: "attributes-desc", label: "Attributes (Z-A)", sort: { key: "attributes", descending: true } },
  ],
];

const KEY_LABELS: Record<SortKey, string> = {
  name: "Name",
  extension: "Type",
  size: "Size",
  modified: "Date modified",
  created: "Date created",
  attributes: "Attributes",
};

const GROUP_CHOICES: { id: GroupBy; label: string }[] = [
  { id: "none", label: "None" },
  { id: "type", label: "Type" },
  { id: "modified", label: "Date modified" },
  { id: "size", label: "Size" },
  { id: "name", label: "Name (A–Z)" },
];

/** The sort & group picker beside the view picker. Each choice sets the key and the direction together. */
export function SortMenu({
  id,
  sort,
  groupBy = "none",
  onSort,
  onGroupBy,
}: {
  id: string;
  sort: SortState;
  groupBy?: GroupBy;
  onSort: (sort: SortState) => void;
  onGroupBy?: (groupBy: GroupBy) => void;
}) {
  const [open, setOpen] = useState(false);
  const title = `Sort: ${KEY_LABELS[sort.key] ?? "Name"} (${sort.descending ? "descending" : "ascending"})${groupBy !== "none" ? ` · Grouped by ${groupBy}` : ""}`;

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(`#${id}`)) {
        return;
      }
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [id, open]);

  return (
    <div id={id} className="relative">
      <button
        id={`${id}-button`}
        type="button"
        title={title}
        aria-label={title}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex h-7 items-center gap-0.5 rounded-md px-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100",
          open && "bg-zinc-800 text-zinc-100",
        )}
      >
        <ArrowUpDown id={`${id}-icon`} className="size-4" aria-hidden="true" />
        <ChevronDown id={`${id}-chevron`} className="size-3" aria-hidden="true" />
      </button>
      {open ? (
        <div id={`${id}-menu`} role="menu" className="absolute top-full right-0 z-40 mt-1 w-60 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl">
          {SORT_GROUPS.map((group, groupIndex) => (
            <div id={`${id}-group-${groupIndex}`} key={groupIndex} role="group">
              {groupIndex > 0 ? <div id={`${id}-sep-${groupIndex}`} role="separator" className="my-1 h-px bg-zinc-800" /> : null}
              {group.map((choice) => {
                const selected = choice.sort.key === sort.key && choice.sort.descending === sort.descending;
                return (
                  <button
                    id={`${id}-${choice.id}`}
                    key={choice.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      setOpen(false);
                      onSort(choice.sort);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-zinc-100 hover:bg-zinc-800"
                  >
                    <span id={`${id}-${choice.id}-label`} className="flex-1">
                      {choice.label}
                    </span>
                    {selected ? <Check id={`${id}-${choice.id}-check`} className="size-3.5 text-sky-400" aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
          ))}
          {onGroupBy ? (
            <div id={`${id}-group-by-section`} role="group">
              <div id={`${id}-sep-group`} role="separator" className="my-1 h-px bg-zinc-800" />
              <p id={`${id}-group-by-heading`} className="px-3 py-1 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                Group by
              </p>
              {GROUP_CHOICES.map((choice) => {
                const selected = groupBy === choice.id;
                return (
                  <button
                    id={`${id}-group-${choice.id}`}
                    key={choice.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      setOpen(false);
                      onGroupBy(choice.id);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-zinc-100 hover:bg-zinc-800"
                  >
                    <span id={`${id}-group-${choice.id}-label`} className="flex-1">
                      {choice.label}
                    </span>
                    {selected ? <Check id={`${id}-group-${choice.id}-check`} className="size-3.5 text-sky-400" aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
