import type { CSSProperties } from "react";
import type { ContextMenuAppearance } from "../../../types/app";

export const defaultAppearance: ContextMenuAppearance = {
  fontSize: 14, paddingY: 4, paddingX: 12, iconSize: 14, iconGap: 8, cornerRadius: 6, separatorSpacing: 4,
};

export const appearanceFields = [
  ["fontSize", "Font size", 10, 24],
  ["iconSize", "Icon size", 10, 28],
  ["paddingY", "Vertical padding", 0, 14],
  ["paddingX", "Horizontal padding", 0, 28],
  ["iconGap", "Icon to label spacing", 0, 20],
  ["separatorSpacing", "Separator spacing", 0, 16],
  ["cornerRadius", "Corner radius", 0, 20],
] as const;

// Match Tailwind's rem sizing so these dimensions follow app zoom.
const rem = (px: number) => `${px / 16}rem`;

const spacing = (px: number) => `calc(var(--spacing) * ${px / 4})`;

export function menuAppearanceStyle(value = defaultAppearance): CSSProperties {
  return {
    fontSize: rem(value.fontSize),
    lineHeight: 20 / 14,
    borderRadius: rem(value.cornerRadius),
    "--menu-x": spacing(value.paddingX),
    "--menu-y": spacing(value.paddingY),
    "--menu-icon": spacing(value.iconSize),
    "--menu-gap": spacing(value.iconGap),
    "--menu-separator": spacing(value.separatorSpacing),
  } as CSSProperties;
}

export const menuRowClass = "flex w-full items-center gap-(--menu-gap) px-(--menu-x) py-(--menu-y) text-left outline-none";
export const menuIconClass = "flex size-[max(calc(var(--spacing)*4),var(--menu-icon))] shrink-0 items-center justify-center text-zinc-400";
