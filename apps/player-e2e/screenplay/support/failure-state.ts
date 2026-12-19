// Used by the target shims (targets/*/scenario.ts): a failed scenario's error gets what the debugger
// panel showed at the failure, when it is open, so a debugger failure says whether the game was paused,
// where, and what had focus (a wait that timed out on the game alone cannot tell).
import type { AnswersQuestions } from '@serenity-js/core';
import { debuggerState } from './debugger-probe';
import { scriptResult } from './page-script';
import { appendToMessage } from './scenario-location';

/** What the debugger panel shows: debugger-probe.ts's `debuggerState`. */
export interface DebuggerState {
  /** The debug status's `data-state`: disabled, running or paused. */
  status: string | null;
  /** The Execution tab's current position, when the game has run a line. */
  location: string | null;
  line: string | null;
  editorTitle: string | null;
  /** The current actions marked as running. */
  runningActions: string[];
  /** The focused element: its tag and nearest data-qa (or `qsp:` data-qsp), or `body`. */
  focus: string;
  /** The end of the main text. */
  mainTextTail: string | null;
}

/** `Debugger at failure: paused at "acts" line 3 | editor "Location: acts" | running actions: none | focus …`. */
export function formatDebuggerState(state: DebuggerState): string {
  const at = state.location === null ? 'no step yet' : `at "${state.location}" line ${state.line ?? '?'}`;
  const parts = [
    `${state.status ?? 'no status'} ${at}`,
    `editor ${state.editorTitle === null ? 'none' : JSON.stringify(state.editorTitle)}`,
    `running actions: ${state.runningActions.length ? state.runningActions.join(', ') : 'none'}`,
    `focus ${state.focus}`,
    `main text ends ${state.mainTextTail === null ? 'absent' : JSON.stringify(state.mainTextTail)}`,
  ];
  return `Debugger at failure: ${parts.join(' | ')}`;
}

/** How long the read may take: a hung page must not hold the failure up. */
const READ_LIMIT_MS = 5000;

/**
 * The debugger's state, formatted; null while the panel is closed, and when it cannot be read in time (a page that
 * is gone or hung): every failed scenario reads it, so a failure that has nothing to do with the debugger stays as is.
 */
async function readDebuggerState(actor: AnswersQuestions): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), READ_LIMIT_MS);
  });
  try {
    const state: DebuggerState | null = await Promise.race([
      actor.answer(scriptResult('the debugger state', debuggerState)),
      limit,
    ]);
    return state === null ? null : formatDebuggerState(state);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Runs `body`; a failure's message gets the debugger's state as a last line while its panel is open. */
export async function withFailureState(actor: AnswersQuestions, body: () => Promise<void>): Promise<void> {
  try {
    await body();
  } catch (error) {
    if (error instanceof Error) {
      const state = await readDebuggerState(actor);
      if (state !== null) appendToMessage(error, `\n${state}`);
    }
    throw error;
  }
}
