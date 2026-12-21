import { type Activity, type AnswersQuestions, Interaction } from '@serenity-js/core';
import { installEditorTrail, readEditorTrail } from './editor-trail-recorder';
import { scriptResult } from './page-script';
import { performer } from './performer';
import { appendToMessage } from './scenario-location';

// A recorder of what happened in the page during a multi-step debugger editor task, added to the task's failure.
// For ToggleLineBreakpoint (debugger/editor/tasks.ts): one failure showed a breakpoint on a line nobody meant to
// click and a game action nobody meant to run, and only the end state was known.
//
// The page records every pointerdown, keydown and focus change itself, with the editor's state just after it and
// 200 ms later (breakpoint markers are drawn 100 ms after a change). It costs no WebDriver call between the steps,
// so it does not change their timing. The recorder itself is editor-trail-recorder.ts.

/** The editor and debugger state the recorder notes. */
export interface EditorState {
  /** The focused element (tag, first class, nearest data-qa or `qsp:` data-qsp), or `body`. */
  focus: string;
  /** The editor's viewport (Monaco's overflow guard) as `WxH at x,y`, null while it is not rendered. */
  viewport: string | null;
  /** The first and last line numbers in view, null when none is rendered. */
  lines: string | null;
  enabled: number[];
  disabled: number[];
  /** The debug status, and the Execution tab's `location:line` once the game ran a line. */
  status: string;
  running: string[];
}

export interface TrailEntry {
  /** Seconds since the recording started. */
  at: number;
  /** `pointerdown at 612,340 on div.glyph-margin-widgets in debug-editor (margin)`, `keydown "3"`, `focusin …`. */
  event: string;
  /** Just after the event's dispatch, and 200 ms later (null until then). */
  after: EditorState | null;
  later: EditorState | null;
}

/** One state as a line: `focus textarea in debug-editor | viewport 400x300 at 10,20 | lines 1-16 | …`. */
export function formatEditorState(state: EditorState): string {
  const list = (numbers: Array<number | string>) => (numbers.length ? numbers.join(', ') : 'none');
  return [
    `focus ${state.focus}`,
    state.viewport === null ? 'no viewport' : `viewport ${state.viewport}`,
    state.lines === null ? 'no lines' : `lines ${state.lines}`,
    `breakpoints enabled ${list(state.enabled)} disabled ${list(state.disabled)}`,
    state.status,
    `running actions ${list(state.running)}`,
  ].join(' | ');
}

/** The trail as lines: each event, the state after it, and the state 200 ms later when it differs. */
export function formatEditorTrail(entries: TrailEntry[]): string[] {
  if (!entries.length) return ['  no pointer, key or focus event'];
  return entries.flatMap((entry) => {
    const after = entry.after === null ? 'not read' : formatEditorState(entry.after);
    const later = entry.later === null ? 'not read' : formatEditorState(entry.later);
    return [
      `  +${entry.at.toFixed(2)}s ${entry.event}`,
      `      then: ${after}`,
      ...(later === after ? [] : [`      200 ms later: ${later}`]),
    ];
  });
}

/** How long a recorder call may take: a hung page must not hold the task or its failure up. */
const READ_LIMIT_MS = 2000;

async function withinLimit<T>(read: Promise<T>): Promise<T | 'timed out'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<'timed out'>((resolve) => {
    timer = setTimeout(() => resolve('timed out'), READ_LIMIT_MS);
  });
  try {
    return await Promise.race([read, limit]);
  } finally {
    clearTimeout(timer);
  }
}

async function readTrail(actor: AnswersQuestions): Promise<string[]> {
  try {
    const entries = await withinLimit(actor.answer(scriptResult('the editor trail', readEditorTrail)));
    if (entries === 'timed out') return ['  could not read the trail (timed out)'];
    if (entries === null) return ['  not recording (was the page reloaded?)'];
    return formatEditorTrail(entries);
  } catch (error) {
    return [`  could not read the trail (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`];
  }
}

/**
 * Performs `steps` while the page records its pointer, key and focus events; a failure's message gets the recorded
 * events, each with the editor's state after it, under `Editor trail during "<title>":`.
 */
export const WithEditorTrail = (title: string, ...steps: Activity[]): Interaction =>
  Interaction.where(`#actor ${title}`, async (actor) => {
    await withinLimit(actor.answer(scriptResult('the editor trail recorder', installEditorTrail)));
    try {
      await performer(actor).attemptsTo(...steps);
    } catch (error) {
      if (error instanceof Error) {
        appendToMessage(error, `\nEditor trail during "${title}":\n${(await readTrail(actor)).join('\n')}`);
      }
      throw error;
    }
  });
