import { File, Folder, HardDrive } from "lucide-react";
import type { CSSProperties } from "react";
import { cn } from "../../lib/cn";
import { useFileIconChoice } from "../../lib/icon-overrides";
import { useIcon } from "../../lib/icons";

type FileIconProps = {
  id: string;
  iconKey: string;
  isDir: boolean;
  /** When `iconKey` is a path, the shared type icon (`.exe`, `.lnk`) to draw until that file's own icon arrives. */
  extension?: string;
  drive?: boolean;
  /** Draw the Windows icon and ignore a saved override. Used while picking an override. */
  plain?: boolean;
  className?: string;
  style?: CSSProperties;
};

/** The Windows shell icon, or a saved override for this extension or MIME type. A shared type icon fills in until a per-file icon arrives. */
export function FileIcon({ id, iconKey, isDir, extension, drive, plain, className, style }: FileIconProps) {
  const choice = useFileIconChoice(iconKey, isDir, extension, drive, plain === true);
  const exact = useIcon(choice.file ? null : choice.key);
  const generic = useIcon(choice.file ? null : choice.fallback);
  const data = choice.file ?? exact ?? generic;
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
