import { open as openFile } from "@tauri-apps/plugin-dialog";
import { File, Trash2 } from "lucide-react";
import { useState } from "react";
import type { IconOverride, IconOverrideMatch, IconOverrideSource } from "../../../../../types/app";
import { loadCustomIcon } from "../../../lib/fs-client";
import { cleanMatchValue, systemIconToken } from "../../../lib/icon-overrides";
import { messageOf, pickedFolderPath } from "../../../lib/message";
import { Button } from "../../Button";
import { FileIcon } from "../../Explorer/FileIcon";
import { SETTING_INPUT, SETTING_SELECT, SettingGroup, SettingRow } from "../../SettingRow";

const MAX_OVERRIDES = 40;

type FileIconSettingsProps = {
  busy: boolean;
  overrides: IconOverride[];
  onChange: (overrides: IconOverride[]) => void;
};

function rowProblem(override: IconOverride, overrides: IconOverride[]) {
  const trimmed = override.value.trim();
  if (!trimmed) {
    return null;
  }
  if (!cleanMatchValue(override.match, trimmed)) {
    return override.match === "mime" ? "Use a MIME type such as image/png." : "Use an extension such as tsx.";
  }
  if (override.source === "system") {
    const icon = override.icon.trim();
    const path = icon.includes("\\") || icon.includes("/") || /^[a-zA-Z]:/.test(icon);
    if (icon && !path && !cleanMatchValue("extension", icon)) {
      return "Use an extension such as pdf, or browse to a file.";
    }
  }
  const value = cleanMatchValue(override.match, trimmed);
  const earlier = overrides.some((other) => other.id !== override.id && other.match === override.match && cleanMatchValue(other.match, other.value) === value);
  if (earlier) {
    return "Another row already matches this. This one is left out when you save.";
  }
  return null;
}

function Preview({ id, override }: { id: string; override: IconOverride }) {
  if (override.source === "upload" && override.icon.startsWith("data:image/")) {
    return <img id={id} src={override.icon} alt="" draggable={false} className="size-5 shrink-0 object-contain" />;
  }
  if (override.source === "system" && override.icon.trim()) {
    const icon = override.icon.trim();
    const key = icon.includes("\\") || icon.includes("/") || /^[a-zA-Z]:/.test(icon) ? icon : `.${icon.replace(/^\.+/, "")}`;
    return <FileIcon id={id} iconKey={key} isDir={false} plain className="size-5" />;
  }
  return <File id={id} aria-hidden="true" className="size-5 shrink-0 text-zinc-500" />;
}

export function FileIconSettings({ busy, overrides, onChange }: FileIconSettingsProps) {
  const [errors, setErrors] = useState<Record<string, string>>({});

  const update = (id: string, patch: Partial<IconOverride>) => {
    onChange(overrides.map((override) => (override.id === id ? { ...override, ...patch } : override)));
  };

  const browseSystem = async (id: string) => {
    const picked = await openFile({ multiple: false, title: "Choose a file whose Windows icon to use" });
    const path = pickedFolderPath(picked);
    if (!path) {
      return;
    }
    const token = systemIconToken(path);
    if (!token) {
      setErrors((current) => ({ ...current, [id]: "That file has no icon to use." }));
      return;
    }
    setErrors((current) => ({ ...current, [id]: "" }));
    update(id, { source: "system", icon: token });
  };

  const upload = async (id: string) => {
    const picked = await openFile({
      multiple: false,
      title: "Choose an icon",
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "ico", "svg"] }],
    });
    const path = pickedFolderPath(picked);
    if (!path) {
      return;
    }
    try {
      const icon = await loadCustomIcon(path);
      setErrors((current) => ({ ...current, [id]: "" }));
      update(id, { source: "upload", icon });
    } catch (caught) {
      setErrors((current) => ({ ...current, [id]: messageOf(caught) }));
    }
  };

  return (
    <SettingGroup id="explorer-settings-icons" title="File icons">
      <SettingRow
        id="explorer-settings-icons-intro"
        title="Override default icons"
        description="Match an extension or the MIME type Windows associates with it. Use a Windows icon, or an image you choose. Other files keep their Windows icons."
      >
        <Button
          id="explorer-settings-icons-add"
          size="sm"
          disabled={busy || overrides.length >= MAX_OVERRIDES}
          onClick={() =>
            onChange([
              ...overrides,
              { id: crypto.randomUUID(), match: "extension", value: "", source: "system", icon: "" },
            ])
          }
        >
          <span id="explorer-settings-icons-add-label">Add</span>
        </Button>
      </SettingRow>
      {overrides.map((override) => {
        const problem = errors[override.id] || (override.value.trim() ? rowProblem(override, overrides) : null);
        const base = `file-icon-${override.id}`;
        return (
          <div id={`${base}-row`} key={override.id} className="flex flex-col gap-2 px-3 py-2.5">
            <div id={`${base}-match-row`} className="flex flex-wrap items-center gap-2">
              <Preview id={`${base}-preview`} override={override} />
              <select
                id={`${base}-match`}
                className={SETTING_SELECT}
                aria-label="Match files by"
                value={override.match}
                disabled={busy}
                onChange={(event) => update(override.id, { match: event.target.value as IconOverrideMatch, value: "" })}
              >
                <option id={`${base}-match-extension`} value="extension">
                  Extension
                </option>
                <option id={`${base}-match-mime`} value="mime">
                  MIME type
                </option>
              </select>
              <input
                id={`${base}-value`}
                className={`${SETTING_INPUT} w-40`}
                value={override.value}
                disabled={busy}
                spellCheck={false}
                placeholder={override.match === "mime" ? "image/png" : "tsx"}
                aria-label={override.match === "mime" ? "MIME type" : "Extension"}
                onChange={(event) => update(override.id, { value: event.target.value })}
                onBlur={() => {
                  const cleaned = cleanMatchValue(override.match, override.value);
                  if (cleaned && cleaned !== override.value) {
                    update(override.id, { value: cleaned });
                  }
                }}
              />
              <Button id={`${base}-remove`} variant="ghost" size="xs" aria-label="Remove override" title="Remove" disabled={busy} onClick={() => onChange(overrides.filter((item) => item.id !== override.id))}>
                <Trash2 id={`${base}-remove-icon`} className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
            <div id={`${base}-source-row`} className="flex flex-wrap items-center gap-2 pl-7">
              <select
                id={`${base}-source`}
                className={SETTING_SELECT}
                aria-label="Icon source"
                value={override.source}
                disabled={busy}
                onChange={(event) => update(override.id, { source: event.target.value as IconOverrideSource, icon: "" })}
              >
                <option id={`${base}-source-system`} value="system">
                  Windows icon
                </option>
                <option id={`${base}-source-upload`} value="upload">
                  Uploaded image
                </option>
              </select>
              {override.source === "system" ? (
                <>
                  <input
                    id={`${base}-system`}
                    className={`${SETTING_INPUT} w-52`}
                    value={override.icon.startsWith("data:") ? "" : override.icon}
                    disabled={busy}
                    spellCheck={false}
                    placeholder="pdf or C:\\Windows\\notepad.exe"
                    aria-label="Windows icon"
                    title="An extension, or a program whose own icon to use"
                    onChange={(event) => update(override.id, { icon: event.target.value })}
                    onBlur={() => {
                      const icon = override.icon.trim();
                      if (!icon || icon.includes("\\") || icon.includes("/") || /^[a-zA-Z]:/.test(icon)) {
                        if (icon !== override.icon) {
                          update(override.id, { icon });
                        }
                        return;
                      }
                      const cleaned = cleanMatchValue("extension", icon);
                      if (cleaned && cleaned !== override.icon) {
                        update(override.id, { icon: cleaned });
                      }
                    }}
                  />
                  <Button id={`${base}-browse`} size="sm" disabled={busy} onClick={() => void browseSystem(override.id)}>
                    <span id={`${base}-browse-label`}>Browse</span>
                  </Button>
                </>
              ) : (
                <Button id={`${base}-upload`} size="sm" disabled={busy} onClick={() => void upload(override.id)}>
                  <span id={`${base}-upload-label`}>{override.icon.startsWith("data:image/") ? "Replace image" : "Choose image"}</span>
                </Button>
              )}
            </div>
            {problem ? (
              <p id={`${base}-error`} className="pl-7 text-xs text-red-400">
                {problem}
              </p>
            ) : !override.value.trim() ? (
              <p id={`${base}-hint`} className="pl-7 text-xs text-zinc-500">
                Add an extension or a MIME type. An empty row is left out when you save.
              </p>
            ) : null}
          </div>
        );
      })}
    </SettingGroup>
  );
}
