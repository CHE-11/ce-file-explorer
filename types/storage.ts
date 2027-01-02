export type DriveKind = "fixed" | "removable" | "network" | "optical" | "ram" | "unknown";

export type DriveInfo = {
  /** Like `C:`. */
  letter: string;
  label: string;
  volumeSerial: number | null;
  fileSystem: string;
  total: number;
  free: number;
  removable: boolean;
  ejectable: boolean;
  kind: DriveKind;
  ntfs: boolean;
};

export type DriveLetterOptions = {
  /** Windows volume GUID path, checked again when the user confirms. */
  volumeId: string;
  letters: string[];
};

export type RuleProblem = {
  /** 1-based. */
  line: number;
  text: string;
  message: string;
};

/** Size of a file or folder, measured on request. */
export type MeasuredPath = {
  path: string;
  size: number;
  files: number;
};

export type RemoveFailure = {
  path: string;
  reason: string;
};

export type RemoveResult = {
  cancelled: boolean;
  removed: number;
  bytes: number;
  /** The items went to the Recycle Bin, so the space returns when it is emptied. */
  recycled: boolean;
  failed: RemoveFailure[];
  failedCount: number;
};
