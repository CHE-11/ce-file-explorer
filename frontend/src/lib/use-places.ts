import { useEffect, useState, useSyncExternalStore } from "react";
import type { KnownFolder } from "../../../types/explorer";
import type { DriveInfo } from "../../../types/storage";
import { knownFolders } from "./fs-client";
import { storageDrives } from "./storage-client";

const DRIVE_POLL_MS = 15_000;

type DriveSnapshot = { drives: DriveInfo[]; refreshing: boolean };

let snapshot: DriveSnapshot = { drives: [], refreshing: false };
let generation = 0;
let subscribers = 0;
let timer = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function publish(next: DriveSnapshot) {
  if (next.refreshing === snapshot.refreshing && next.drives === snapshot.drives) {
    return;
  }
  snapshot = next;
  emit();
}

/** Reads the drive list again. `manual` spins the refresh button until the read finishes. */
function loadDrives(manual = false) {
  const ticket = ++generation;
  if (manual) {
    publish({ drives: snapshot.drives, refreshing: true });
  }
  return storageDrives()
    .then((next) => {
      if (ticket !== generation) {
        return;
      }
      const same = JSON.stringify(snapshot.drives) === JSON.stringify(next);
      publish({ drives: same ? snapshot.drives : next, refreshing: false });
    })
    .catch(() => {
      if (ticket === generation) {
        publish({ drives: snapshot.drives, refreshing: false });
      }
    });
}

function onFocus() {
  void loadDrives();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  subscribers += 1;
  if (subscribers === 1) {
    void loadDrives();
    timer = window.setInterval(() => void loadDrives(), DRIVE_POLL_MS);
    window.addEventListener("focus", onFocus);
  }
  return () => {
    listeners.delete(listener);
    subscribers -= 1;
    if (subscribers === 0) {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    }
  };
}

/** Asks Windows for the current drives. The sidebar button and the This PC page share this list. */
export function refreshDrives() {
  return loadDrives(true);
}

/** Drives, refreshed every few seconds and when the window gets focus, so USB sticks show up. */
export function useDrives() {
  const current = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  return { drives: current.drives, refreshing: current.refreshing, refresh: refreshDrives };
}

let knownCache: KnownFolder[] | null = null;

export function useKnownFolders() {
  const [folders, setFolders] = useState<KnownFolder[]>(knownCache ?? []);
  useEffect(() => {
    if (knownCache) {
      return;
    }
    let live = true;
    void knownFolders()
      .then((next) => {
        knownCache = next;
        if (live) {
          setFolders(next);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return folders;
}
