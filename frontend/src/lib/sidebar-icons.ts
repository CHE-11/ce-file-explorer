import {
  Archive,
  Book,
  Bookmark,
  Briefcase,
  Camera,
  Cloud,
  Code,
  Database,
  Download,
  FileText,
  Film,
  Flag,
  Folder,
  Gamepad2,
  Globe,
  Heart,
  Home,
  Image,
  Mail,
  Music,
  Package,
  Pin,
  SquareTerminal,
  Star,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { FavoriteGroup } from "../../../types/app";

export type SidebarIconChoice = {
  id: string;
  label: string;
  icon: LucideIcon;
  className: string;
  group: "folder" | "symbol";
};

/** Icons an alias can wear. Ids are saved on the favorite and must stay stable. */
export const SIDEBAR_ICONS: SidebarIconChoice[] = [
  { id: "folder-amber", label: "Yellow folder", icon: Folder, className: "text-amber-300", group: "folder" },
  { id: "folder-amber-pale", label: "Pale folder", icon: Folder, className: "text-amber-200", group: "folder" },
  { id: "folder-red", label: "Red folder", icon: Folder, className: "text-red-400", group: "folder" },
  { id: "folder-violet", label: "Purple folder", icon: Folder, className: "text-violet-300", group: "folder" },
  { id: "folder-sky", label: "Blue folder", icon: Folder, className: "text-sky-400", group: "folder" },
  { id: "folder-sky-deep", label: "Deep blue folder", icon: Folder, className: "text-sky-600", group: "folder" },
  { id: "folder-emerald", label: "Green folder", icon: Folder, className: "text-emerald-400", group: "folder" },
  { id: "folder-zinc", label: "Gray folder", icon: Folder, className: "text-zinc-300", group: "folder" },
  { id: "home", label: "Home", icon: Home, className: "text-sky-400", group: "symbol" },
  { id: "star", label: "Star", icon: Star, className: "text-amber-300", group: "symbol" },
  { id: "heart", label: "Heart", icon: Heart, className: "text-red-400", group: "symbol" },
  { id: "bookmark", label: "Bookmark", icon: Bookmark, className: "text-violet-300", group: "symbol" },
  { id: "download", label: "Downloads", icon: Download, className: "text-emerald-400", group: "symbol" },
  { id: "image", label: "Pictures", icon: Image, className: "text-sky-300", group: "symbol" },
  { id: "music", label: "Music", icon: Music, className: "text-violet-300", group: "symbol" },
  { id: "film", label: "Video", icon: Film, className: "text-red-400", group: "symbol" },
  { id: "file-text", label: "Documents", icon: FileText, className: "text-zinc-300", group: "symbol" },
  { id: "code", label: "Code", icon: Code, className: "text-emerald-400", group: "symbol" },
  { id: "terminal", label: "Terminal", icon: SquareTerminal, className: "text-zinc-300", group: "symbol" },
  { id: "briefcase", label: "Work", icon: Briefcase, className: "text-amber-400", group: "symbol" },
  { id: "gamepad", label: "Games", icon: Gamepad2, className: "text-violet-300", group: "symbol" },
  { id: "camera", label: "Camera", icon: Camera, className: "text-sky-400", group: "symbol" },
  { id: "book", label: "Books", icon: Book, className: "text-amber-300", group: "symbol" },
  { id: "archive", label: "Archive", icon: Archive, className: "text-amber-400", group: "symbol" },
  { id: "cloud", label: "Cloud", icon: Cloud, className: "text-sky-300", group: "symbol" },
  { id: "database", label: "Database", icon: Database, className: "text-emerald-400", group: "symbol" },
  { id: "users", label: "People", icon: Users, className: "text-sky-400", group: "symbol" },
  { id: "mail", label: "Mail", icon: Mail, className: "text-amber-300", group: "symbol" },
  { id: "globe", label: "Web", icon: Globe, className: "text-sky-400", group: "symbol" },
  { id: "package", label: "Package", icon: Package, className: "text-amber-400", group: "symbol" },
  { id: "wrench", label: "Tools", icon: Wrench, className: "text-zinc-300", group: "symbol" },
  { id: "pin", label: "Pin", icon: Pin, className: "text-red-400", group: "symbol" },
  { id: "flag", label: "Flag", icon: Flag, className: "text-red-400", group: "symbol" },
];

const BY_ID = new Map(SIDEBAR_ICONS.map((choice) => [choice.id, choice]));

/** The saved icon, or null when the alias should keep the Windows icon. */
export function sidebarIcon(id: string | undefined | null) {
  if (!id) {
    return null;
  }
  return BY_ID.get(id) ?? null;
}

/** The alias without a sidebar icon, so it uses the Windows icon again. */
export function withoutSidebarIcon<T extends { icon?: string }>(item: T): T {
  if (item.icon === undefined) {
    return item;
  }
  const next = { ...item };
  delete next.icon;
  return next;
}

/** Drops an icon id this build does not draw. The next save writes the alias without it. */
export function normalizeFavoriteIcons(groups: FavoriteGroup[]): FavoriteGroup[] {
  let changed = false;
  const next = groups.map((group) => {
    let itemsChanged = false;
    const items = group.items.map((item) => {
      if (sidebarIcon(item.icon)) {
        return item;
      }
      if (item.icon === undefined) {
        return item;
      }
      itemsChanged = true;
      return withoutSidebarIcon(item);
    });
    if (!itemsChanged) {
      return group;
    }
    changed = true;
    return { ...group, items };
  });
  return changed ? next : groups;
}
