import { describe, expect, it } from 'vitest';
import { formatDebuggerState, type DebuggerState } from './failure-state';

const paused: DebuggerState = {
  status: 'paused',
  location: 'acts',
  line: '3',
  editorTitle: 'Location: acts',
  runningActions: ['detached'],
  focus: 'textarea in debug-editor',
  mainTextTail: 'ACTS START',
};

describe('formatDebuggerState', () => {
  it('names the status, the step, the editor, the running actions, the focus and the end of the main text', () => {
    expect(formatDebuggerState(paused)).toBe(
      'Debugger at failure: paused at "acts" line 3 | editor "Location: acts" | running actions: detached' +
        ' | focus textarea in debug-editor | main text ends "ACTS START"',
    );
  });
  it('says what is missing before the game has run a line', () => {
    expect(
      formatDebuggerState({
        status: null,
        location: null,
        line: null,
        editorTitle: null,
        runningActions: [],
        focus: 'body',
        mainTextTail: null,
      }),
    ).toBe(
      'Debugger at failure: no status no step yet | editor none | running actions: none | focus body | main text ends absent',
    );
  });
  it('keeps a step without a line readable', () => {
    expect(formatDebuggerState({ ...paused, line: null, runningActions: ['a', 'b'] })).toContain(
      'paused at "acts" line ? | editor "Location: acts" | running actions: a, b',
    );
  });
});
