import { useEffect, useState } from "react";
import type { FileDetails, FsEntry } from "../../../../types/explorer";
import { typeName } from "../../lib/entries";
import { formatBytes, formatDateTime } from "../../lib/format";
import { fileDetails } from "../../lib/fs-client";

const DETAIL_EXTENSIONS = new Set(["exe", "dll", "sys", "msi", "ocx", "cpl", "scr"]);

type PropertiesTableProps = {
  idPrefix: string;
  entry: FsEntry;
  folderSize: number | null;
  folderFiles: number | null;
  dimensions: { width: number; height: number } | null;
  duration: number | null;
};

function formatDuration(seconds: number) {
  const whole = Math.round(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`;
}

/** Name, size, dates, attributes, and version details for programs. */
export function PropertiesTable({ idPrefix, entry, folderSize, folderFiles, dimensions, duration }: PropertiesTableProps) {
  const [details, setDetails] = useState<FileDetails | null>(null);

  useEffect(() => {
    setDetails(null);
    if (entry.isDir || !DETAIL_EXTENSIONS.has(entry.extension)) {
      return;
    }
    let live = true;
    void fileDetails(entry.path)
      .then((next) => {
        if (live) {
          setDetails(next);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [entry.path, entry.isDir, entry.extension]);

  const rows: [string, string][] = [
    ["Type", typeName(entry)],
    [
      "Size",
      entry.isDir
        ? folderSize !== null
          ? `${formatBytes(folderSize)}${folderFiles !== null ? ` · ${folderFiles.toLocaleString()} files` : ""}`
          : "—"
        : `${formatBytes(entry.size)} (${entry.size.toLocaleString()} bytes)`,
    ],
  ];
  if (dimensions) {
    rows.push(["Dimensions", `${dimensions.width} × ${dimensions.height}`]);
  }
  if (duration !== null && Number.isFinite(duration)) {
    rows.push(["Length", formatDuration(duration)]);
  }
  rows.push(["Modified", formatDateTime(entry.modified)], ["Created", formatDateTime(entry.created)], ["Accessed", formatDateTime(entry.accessed)]);
  rows.push(["Attributes", entry.attributeText]);
  if (details?.description) {
    rows.push(["Description", details.description]);
  }
  if (details?.company) {
    rows.push(["Company", details.company]);
  }
  if (details?.product) {
    rows.push(["Product", details.product]);
  }
  if (details?.version) {
    rows.push(["Version", details.version]);
  }
  rows.push(["Location", entry.path]);

  return (
    <dl id={`${idPrefix}-properties`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
      {rows.map(([label, value]) => {
        const key = label.toLowerCase();
        return (
          <div id={`${idPrefix}-prop-${key}`} key={label} className="contents">
            <dt id={`${idPrefix}-prop-${key}-label`} className="text-zinc-500">
              {label}
            </dt>
            <dd id={`${idPrefix}-prop-${key}-value`} className="m-0 break-words text-zinc-200 select-text">
              {value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
