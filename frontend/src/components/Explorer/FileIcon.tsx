import { File, Folder, HardDrive } from "lucide-react";
import type { CSSProperties } from "react";
import { cn } from "../../lib/cn";
import { useIcon } from "../../lib/icons";

type FileIconProps = {
  id: string;
  iconKey: string;
  isDir: boolean;
  drive?: boolean;
  className?: string;
  style?: CSSProperties;
};

/** The Windows shell icon, with a plain glyph until it loads. */
export function FileIcon({ id, iconKey, isDir, drive, className, style }: FileIconProps) {
  const data = useIcon(iconKey);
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
