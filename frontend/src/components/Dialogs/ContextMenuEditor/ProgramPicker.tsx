import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { AppWindow, Check, ChevronDown, FolderOpen, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useIcon } from "../../../lib/icons";
import { cn } from "../../../lib/cn";

type Program = { name: string; path: string };
let catalog: Promise<Program[]> | null = null;
function loadPrograms() {
  catalog ??= invoke<Program[]>("installed_programs").catch((error) => {
    catalog = null;
    throw error;
  });
  return catalog;
}

export function ProgramIcon({ id, path, className = "size-5" }: { id?: string; path: string; className?: string }) {
  const icon = useIcon(path || null);
  return icon ? <img id={id} src={icon} alt="" className={cn(className, "shrink-0 object-contain")} /> : <AppWindow id={id} aria-hidden="true" className={cn(className, "shrink-0 text-zinc-400")} />;
}

export function ProgramPicker({ id, value, onChange }: { id: string; value: string; onChange: (program: Program) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [programs, setPrograms] = useState<Program[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const selected = programs.find((program) => program.path.toLowerCase() === value.toLowerCase());
  const shown = programs.filter((program) => `${program.name} ${program.path}`.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    void loadPrograms().then((items) => {
      if (live) setPrograms(items);
    }).catch((reason: unknown) => {
      if (live) setError(String(reason));
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [attempt]);

  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setExpanded(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [expanded]);

  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (program: Program) => {
    onChange(program);
    setExpanded(false);
    setQuery("");
    trigger.current?.focus();
  };

  return (
    <div ref={root} className="min-w-0 flex-1" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
    }} onKeyDown={(event) => {
      if (expanded && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
        trigger.current?.focus();
      }
    }}>
      <button id={id} ref={trigger} type="button" aria-haspopup="listbox" aria-expanded={expanded} aria-controls={`${id}-list`} onClick={() => {
        setExpanded(!expanded);
        setQuery("");
        setActive(0);
      }} className="flex min-h-9 w-full items-center gap-2 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-left text-sm text-zinc-100 hover:border-zinc-500 focus-visible:outline-sky-500">
        <ProgramIcon path={value} />
        <span className="min-w-0 flex-1 truncate">{selected?.name || (value ? programName(value) : "Select a program…")}</span>
        <ChevronDown className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
      </button>
      {expanded ? (
        <div className="mt-1 overflow-hidden rounded-md border border-zinc-600 bg-zinc-950 shadow-xl">
          <div className="flex items-center gap-2 border-b border-zinc-800 px-2">
            <Search className="size-4 text-zinc-500" aria-hidden="true" />
            <input autoFocus role="combobox" aria-label="Search programs" aria-autocomplete="list" aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={shown[active] ? `${id}-option-${active}` : undefined} value={query} onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }} onKeyDown={(event) => {
              if (["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
                event.preventDefault();
                event.stopPropagation();
                if (event.key === "Enter") {
                  if (shown[active]) choose(shown[active]);
                } else {
                  setActive((index) => Math.max(0, Math.min(shown.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))));
                }
              }
            }} placeholder="Search programs…" className="h-9 min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none" />
          </div>
          {loading ? <p role="status" className="p-3 text-xs text-zinc-400">Finding programs…</p> : null}
          {error ? <div role="alert" className="p-3 text-xs text-amber-300">{error} <button type="button" className="underline" onClick={() => setAttempt((count) => count + 1)}>Retry</button></div> : null}
          <div ref={list} id={`${id}-list`} role="listbox" aria-label="Programs" aria-busy={loading} className="max-h-52 overflow-y-auto p-1">
            {shown.map((program, index) => (
              <div id={`${id}-option-${index}`} key={program.path} data-index={index} role="option" aria-selected={program.path.toLowerCase() === value.toLowerCase()} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(program)} onMouseMove={() => setActive(index)} title={program.path} className={cn("flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm text-zinc-100", index === active ? "bg-sky-500/20" : "hover:bg-zinc-800")}>
                <ProgramIcon path={program.path} />
                <span className="min-w-0 flex-1 truncate">{program.name}</span>
                {program.path.toLowerCase() === value.toLowerCase() ? <Check aria-hidden="true" className="size-4 text-sky-400" /> : null}
              </div>
            ))}
          </div>
          {!loading && !error && !shown.length ? <p role="status" className="p-3 text-xs text-zinc-400">{query ? "No matching programs." : "No registered programs found."} Browse for a program below.</p> : null}
        </div>
      ) : null}
      <button type="button" className="mt-1.5 flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-100" onClick={() => {
        void open({ multiple: false, title: "Choose a program", filters: [{ name: "Programs", extensions: ["exe", "bat", "cmd"] }] }).then((path) => {
          if (typeof path === "string") choose({ name: programName(path), path });
        }).catch((reason: unknown) => { setError(String(reason)); setExpanded(true); });
      }}><FolderOpen className="size-3.5" aria-hidden="true" />Browse for another program…</button>
    </div>
  );
}

function programName(path: string) {
  return (path.split(/[\\/]/).pop() ?? path).replace(/\.(exe|bat|cmd)$/i, "");
}
