import type { ContextMenuAppearance } from "../../../../../types/app";
import { appearanceFields } from "../../../lib/context-menu-appearance";

type Props = {
  value: ContextMenuAppearance;
  onChange: (next: ContextMenuAppearance) => void;
};

export function AppearancePanel({ value, onChange }: Props) {
  return (
    <div id="menu-appearance" className="min-h-0 overflow-y-auto px-6 py-3">
      {appearanceFields.map(([key, label, min, max]) => {
        const id = `menu-appearance-${key}`;
        return (
          <div id={`${id}-row`} key={key} className="grid grid-cols-[1fr_auto] items-center gap-2 border-b border-zinc-800 py-3 text-sm">
            <label id={`${id}-label`} htmlFor={id} className="text-zinc-200">{label}</label>
            <output id={`${id}-value`} htmlFor={id} className="text-xs text-sky-300 tabular-nums">{value[key]} px</output>
            <input
              id={id}
              type="range"
              min={min}
              max={max}
              value={value[key]}
              aria-valuetext={`${value[key]} pixels`}
              onChange={(event) => onChange({ ...value, [key]: event.currentTarget.valueAsNumber })}
              className="col-span-2 w-full cursor-pointer accent-sky-400"
            />
          </div>
        );
      })}
    </div>
  );
}
