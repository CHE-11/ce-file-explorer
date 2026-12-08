/** `Screenshot 2026-12-07 181530.png`, without characters Windows rejects in a name. */
export function screenshotName(now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `Screenshot ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;
}

/** The clipboard is one address, not a note that happens to mention one. */
export function pastedUrl(text: string): string | null {
  const value = text.trim();
  if (/^https?:\/\/\S+$/i.test(value)) {
    return value;
  }
  if (/^www\.\S+\.\S+$/i.test(value)) {
    return `https://${value}`;
  }
  return null;
}

/** `https://mail.google.com/mail/u/2/#inbox` becomes `mail_google_com_mail_u_2_#inbox`. */
export function urlFileStem(url: string) {
  let rest = url.trim().replace(/^https?:\/\//i, "");
  rest = rest.replace(/^www\./i, "");
  const hashAt = rest.indexOf("#");
  const hash = hashAt >= 0 ? rest.slice(hashAt) : "";
  const before = (hashAt >= 0 ? rest.slice(0, hashAt) : rest).split("?")[0] ?? "";
  const cleaned = `${before}${hash}`
    .replace(/[\\/:*?"<>|.\s]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (cleaned.slice(0, 120) || "link").replace(/\.+$/, "");
}

export function withExtension(name: string, extension: string) {
  return name.toLowerCase().endsWith(extension.toLowerCase()) ? name : `${name}${extension}`;
}

/** Keeps an extension already typed, otherwise takes one from the address path. */
export function downloadName(stem: string, url: string) {
  if (/\.[A-Za-z0-9]{1,8}$/.test(stem)) {
    return stem;
  }
  try {
    const base = new URL(url).pathname.split("/").pop() ?? "";
    const match = /\.([A-Za-z0-9]{1,8})$/.exec(base);
    return match ? `${stem}.${match[1].toLowerCase()}` : stem;
  } catch {
    return stem;
  }
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** A short `.txt` name taken from the first line of pasted text. */
export function textFileName(text: string) {
  const line = text
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find(Boolean) ?? "Pasted text";
  const stem = line
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48)
    .trim()
    .replace(/\.+$/, "");
  const base = stem || "Pasted text";
  if (RESERVED.test(base.replace(/\.txt$/i, ""))) {
    return "Pasted text.txt";
  }
  return base.toLowerCase().endsWith(".txt") ? base : `${base}.txt`;
}
