import { Check, ChevronLeft, Monitor, Trash2 } from "lucide-react";
import { cn } from "../../lib/cn";
import { iconKey } from "../../lib/icons";
import { isRecycleBinPath, isThisPcPath } from "../../lib/paths";
import { SIDEBAR_ICONS, sidebarIcon } from "../../lib/sidebar-icons";
import { FileIcon } from "./FileIcon";

type SidebarIconMenuProps = {
  path: string;
  icon?: string;
  onBack: () => void;
  onPick: (icon: string) => void;
};

/** The icon page of an alias's right-click menu. */
export function SidebarIconMenu({ path, icon, onBack, onPick }: SidebarIconMenuProps) {
  const place = isThisPcPath(path) ? "this-pc" : isRecycleBinPath(path) ? "recycle-bin" : null;
  const current = sidebarIcon(icon)?.id;
  const folders = SIDEBAR_ICONS.filter((choice) => choice.group === "folder");
  const symbols = SIDEBAR_ICONS.filter((choice) => choice.group === "symbol");

  return (
    <div id="context-menu-icons">
      <button
        id="context-menu-icons-back"
        type="button"
        onClick={onBack}
        className="flex w-full items-center gap-2 px-3 py-1 text-left text-zinc-200 outline-none hover:bg-zinc-800 focus:bg-zinc-800"
      >
        <ChevronLeft id="context-menu-icons-back-icon" className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
        <span id="context-menu-icons-back-label" className="flex-1 truncate">
          Change icon
        </span>
      </button>
      <div id="context-menu-icons-rule" className="my-1 h-px bg-zinc-800" />
      <button
        id="context-menu-icon-default"
        type="button"
        role="menuitemradio"
        aria-checked={!current}
        title="Windows icon"
        onClick={() => onPick("")}
        className={cn(
          "flex w-full items-center gap-2 px-3 py-1 text-left text-zinc-200 outline-none hover:bg-zinc-800 focus:bg-zinc-800",
          !current && "bg-zinc-800",
        )}
      >
        <span id="context-menu-icon-default-glyph" className="flex size-4 shrink-0 items-center justify-center">
          {place === "this-pc" ? (
            <Monitor id="context-menu-icon-default-icon" className="size-4 text-sky-400" aria-hidden="true" />
          ) : place === "recycle-bin" ? (
            <Trash2 id="context-menu-icon-default-icon" className="size-4 text-zinc-400" aria-hidden="true" />
          ) : (
            <FileIcon id="context-menu-icon-default-icon" iconKey={iconKey({ isDir: true, extension: "", path })} isDir />
          )}
        </span>
        <span id="context-menu-icon-default-label" className="flex-1 truncate">
          Windows icon
        </span>
        {!current ? <Check id="context-menu-icon-default-check" className="size-3.5 shrink-0 text-sky-400" aria-hidden="true" /> : null}
      </button>
      <IconGroup id="context-menu-icons-folders" label="Folders" choices={folders} current={current} onPick={onPick} />
      <IconGroup id="context-menu-icons-symbols" label="Icons" choices={symbols} current={current} onPick={onPick} />
    </div>
  );
}

function IconGroup({
  id,
  label,
  choices,
  current,
  onPick,
}: {
  id: string;
  label: string;
  choices: typeof SIDEBAR_ICONS;
  current: string | undefined;
  onPick: (icon: string) => void;
}) {
  return (
    <div id={id}>
      <p id={`${id}-label`} className="px-3 pt-1.5 text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
        {label}
      </p>
      <div id={`${id}-grid`} className="grid grid-cols-6 gap-0.5 px-2 py-1">
        {choices.map((choice) => {
          const Glyph = choice.icon;
          const selected = current === choice.id;
          return (
            <button
              id={`context-menu-icon-${choice.id}`}
              key={choice.id}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              title={choice.label}
              onClick={() => onPick(choice.id)}
              className={cn(
                "flex size-8 items-center justify-center rounded-md outline-none hover:bg-zinc-800 focus:bg-zinc-800",
                selected && "bg-zinc-800 ring-1 ring-sky-500",
              )}
            >
              <Glyph id={`context-menu-icon-${choice.id}-glyph`} className={cn("size-4", choice.className)} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
