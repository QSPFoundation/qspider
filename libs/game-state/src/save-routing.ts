// The routing and the handshakes of saving and loading (save.ts, pause-screen.ts, qsp-api.ts), apart from the
// storage and the engine. Light: only xoid atoms.
import type { QspErrorData } from '@qsp/wasm-engine';
import { create } from 'xoid';

/** Set while the engine waits on a load (OPENGAME): the player answers it when the load is done. */
export const saveLoadedCallback$ = create<null | (() => void)>();
/** Set while the engine waits on a save (SAVEGAME): the player answers it when the save is done. */
export const gameSavedCallback$ = create<null | (() => void)>();
/** What the player asked the saves panel for (`save` or `load`); null when nothing, so the panel shows both. */
export const requestedAction$ = create<string | null>(null);

export type QspSaveCommand = 'load' | 'save' | 'clear';
export type SaveContext = { slot_index: number; save_path: string };
/** A numbered slot or a named path. */
export type SaveTarget = { slot: number } | { path: string };

/** Where a save command from the saves panel goes: a slot above 0, else the path, else nowhere. */
export function saveCommandTarget(context: SaveContext): SaveTarget | null {
  if (context.slot_index > 0) return { slot: context.slot_index };
  if (context.save_path) return { path: context.save_path };
  return null;
}

/** The engine's "Can't load file!": it rejected a save (made by an older engine, damaged) or a game file. */
const CANT_LOAD_FILE = 16;

export type ErrorPlace = Pick<QspErrorData, 'errorCode' | 'location' | 'actionIndex' | 'line'>;
export interface SaveLoadState {
  loading: boolean;
  /** The error of the last save load, if the engine rejected the save. */
  failedAt: ErrorPlace | null;
}

const saveLoad: SaveLoadState = { loading: false, failedAt: null };

/**
 * Whether an engine error is a save the engine rejected. A load the game started (OPENGAME) reports it twice, the
 * second time from the same place after the load is over.
 */
export function isFailedSaveLoad(error: ErrorPlace, { loading, failedAt }: SaveLoadState): boolean {
  if (error.errorCode !== CANT_LOAD_FILE) return false;
  if (loading) return true;
  return (
    failedAt !== null &&
    error.location === failedAt.location &&
    error.actionIndex === failedAt.actionIndex &&
    error.line === failedAt.line
  );
}

/** Runs the engine's load of a save, so that its error is known as a failed save load (`noteEngineError`). */
export async function trackSaveLoad(load: () => Promise<void>): Promise<void> {
  saveLoad.loading = true;
  saveLoad.failedAt = null;
  try {
    await load();
  } finally {
    saveLoad.loading = false;
  }
}

/** Whether this engine error is a failed save load; remembers it for its second report. */
export function noteEngineError(error: ErrorPlace): boolean {
  const failed = isFailedSaveLoad(error, saveLoad);
  if (failed) saveLoad.failedAt = error;
  return failed;
}

/** A save is stored: answers the engine's SAVEGAME, if it waits, and drops the saves panel's request. */
export function finishSave(): void {
  const saved = gameSavedCallback$.value;
  saved?.();
  gameSavedCallback$.set(null);
  requestedAction$.set(null);
}

/** A load is over, done or failed: drops the request and the engine's OPENGAME callback, then answers it. */
export function resumeAfterLoad(): void {
  const loaded = saveLoadedCallback$.value;
  saveLoadedCallback$.set(null);
  requestedAction$.set(null);
  loaded?.();
}

/** The saves panel is closed: the engine's waiting SAVEGAME / OPENGAME are answered as cancelled. */
export function cancelPendingSaveCallbacks(): void {
  requestedAction$.set(null);
  if (saveLoadedCallback$.value) {
    saveLoadedCallback$.value();
    saveLoadedCallback$.set(null);
  }
  if (gameSavedCallback$.value) {
    gameSavedCallback$.value();
    gameSavedCallback$.set(null);
  }
}
