import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { sidebarIcon } from "../../lib/sidebar-icons";

type SidebarGlyphProps = {
  id: string;
  icon?: string;
  className?: string;
  children?: ReactNode;
};

/** A chosen sidebar icon, or `children` when the alias still uses the Windows icon. */
export function SidebarGlyph({ id, icon, className, children }: SidebarGlyphProps) {
  const chosen = sidebarIcon(icon);
  if (!chosen) {
    return children ?? null;
  }
  const Glyph = chosen.icon;
  return <Glyph id={id} aria-hidden="true" className={cn("size-4 shrink-0", chosen.className, className)} />;
}
