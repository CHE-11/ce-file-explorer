export type RenameKind = "keep" | "prefix" | "suffix" | "number" | "replace" | "regex" | "case" | "template";

export type CaseMode = "none" | "lower" | "upper" | "title" | "snake" | "kebab" | "camel" | "pascal";

export type CaseTarget = "stem" | "all" | "extension";

export type RenameName = {
  from: string;
  name: string;
};

export type RenamePlan = {
  paths: string[];
  kind: RenameKind;
  text: string;
  replacement: string;
  start: number;
  pad: number;
  names: RenameName[];
  /** When set, rename the given files and folders and skip anything inside them. */
  rootsOnly?: boolean;
  caseMode?: CaseMode;
  caseTarget?: CaseTarget;
  caseInsensitive?: boolean;
};

export type RenameRow = {
  from: string;
  to: string;
  ok: boolean;
  message: string;
};
