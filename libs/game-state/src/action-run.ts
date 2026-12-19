import type { DebugRecord } from './debug';

/** Where a step belongs: the code of its location (or base action), the running action's own code, or other code. */
export type StepPlace = 'location' | 'action' | 'code';

export interface ActionRun {
  /** Index in the current actions list when it started. */
  index: number;
  name: string;
  /** The action's code lines, saved at start. */
  lines: string[];
  /** `record.loc` of its first own step; null until then. */
  loc: string | null;
}

export function codeLinesOf(code: string): string[] {
  return code.split(/\r?\n/);
}

/**
 * The line a step runs in its code block: `localLine` in code that runs from a line (DYNAMIC, DYNEVAL, a dynamic
 * action, code the player runs), else `line` in the location or base action code.
 */
export function stepLine(record: DebugRecord): number {
  return record.localLine > 0 ? record.localLine : record.line;
}

/** Whether a step runs lines of the saved action code: its lines equal the saved ones from its line number on. */
export function isActionStep(record: DebugRecord, actionLines: string[]): boolean {
  const line = stepLine(record);
  if (line < 1) return false;
  const lines = codeLinesOf(record.code).map((text) => text.trim());
  const saved = actionLines.slice(line - 1, line - 1 + lines.length).map((text) => text.trim());
  return saved.length === lines.length && lines.every((text, i) => text === saved[i]);
}

/** Fixes the location of a run at its first own step; a settled run is returned as is. */
export function settleRun(run: ActionRun, record: DebugRecord): ActionRun {
  return run.loc === null ? { ...run, loc: record.loc } : run;
}

/**
 * Where a step belongs. The engine tells code run from a line (`localLine` > 0) from the location's own code: an act
 * written in the location runs there, while an action made by `dynamic` runs in its own block. A step in such a
 * block is the running action's when its lines are the action's saved lines, and other code (a DYNAMIC, code the
 * player runs) when not.
 */
export function placeStep(record: DebugRecord, run: ActionRun | null): StepPlace {
  if (record.localLine === 0) return 'location';
  if (run && run.loc === record.loc && record.actIndex < 0 && isActionStep(record, run.lines)) return 'action';
  return 'code';
}
