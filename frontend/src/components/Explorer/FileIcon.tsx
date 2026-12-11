import { File, Folder, HardDrive } from "lucide-react";
import type { CSSProperties } from "react";
import { cn } from "../../lib/cn";
import { shellFallback, useIcon } from "../../lib/icons";

type FileIconProps = {
  id: string;
  iconKey: string;
  isDir: boolean;
  /** When `iconKey` is a path, the shared type icon (`.exe`, `.lnk`) to draw until that file's own icon arrives. */
  extension?: string;
  drive?: boolean;
  className?: string;
  style?: CSSProperties;
};

/** The Windows shell icon. A shared type icon fills in until a per-file icon arrives. */
export function FileIcon({ id, iconKey, isDir, extension, drive, className, style }: FileIconProps) {
  const exact = useIcon(iconKey);
  const generic = useIcon(shellFallback(iconKey, isDir, extension, drive));
  const data = exact ?? generic;
  if (data) {
    return <img id={id} src={data} alt="" draggable={false} style={style} className={cn("size-4 shrink-0 object-contain", className)} />;
  }
  const Glyph = drive ? HardDrive : isDir ? Folder : File;
  return (
    <Glyph
      id={id}
      aria-hidden="true"
      style={style}
      className={cn("size-4 shrink-0", isDir ? "text-amber-300" : "text-zinc-400", className)}
    />
  );
}
