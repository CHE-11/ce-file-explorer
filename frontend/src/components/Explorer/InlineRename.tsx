import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { useExplorerActions } from "../../lib/explorer-actions";

type InlineRenameProps = {
  id: string;
  name: string;
  isDir: boolean;
  onCommit: (name: string) => void;
  onCancel: () => void;
  className?: string;
};

const INVALID = /[<>:"/\\|?*]/;

/** ` - Copy` or ` - Copy (2)` at the end of the name. A file extension stays outside the suffix. */
function copySuffix(value: string, isDir: boolean): { start: number; end: number } | null {
  const dot = value.lastIndexOf(".");
  const stem = value.slice(0, !isDir && dot > 0 ? dot : value.length);
  const match = / - Copy(?: \(\d+\))?$/.exec(stem);
  if (!match) {
    return null;
  }
  return { start: match.index, end: match.index + match[0].length };
}

/** Edits a name in place. Enter saves, Escape cancels, and leaving the field saves. */
export function InlineRename({ id, name, isDir, onCommit, onCancel, className }: InlineRenameProps) {
  const actions = useExplorerActions();
  const [value, setValue] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const field = input.current;
    if (!field) {
      return;
    }
    field.focus();
    const dot = name.lastIndexOf(".");
    field.setSelectionRange(0, !isDir && dot > 0 ? dot : name.length);
  }, [name, isDir]);

  const invalid = INVALID.test(value) ? 'A name cannot contain < > : " / \\ | ? *' : undefined;

  const commit = () => {
    if (done.current) {
      return;
    }
    done.current = true;
    if (invalid) {
      actions.notify(invalid, "error");
      onCancel();
      return;
    }
    onCommit(value);
  };

  return (
    <input
      id={id}
      ref={input}
      value={value}
      spellCheck={false}
      aria-label="New name"
      aria-invalid={!!invalid}
      title={invalid}
      onChange={(event) => setValue(event.target.value)}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => {
        event.stopPropagation();
        const field = event.currentTarget;
        const select = () => {
          const suffix = copySuffix(field.value, isDir);
          const caret = field.selectionStart;
          if (!suffix || caret === null || caret < suffix.start || caret >= suffix.end) {
            return;
          }
          field.setSelectionRange(suffix.start, suffix.end);
        };
        select();
        requestAnimationFrame(select);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
      onBlur={commit}
      className={cn(
        "h-full min-w-0 flex-1 rounded-sm border bg-zinc-950 px-1 text-zinc-100 outline-none",
        invalid ? "border-red-500" : "border-sky-500",
        className,
      )}
    />
  );
}
