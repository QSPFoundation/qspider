import { describe, expect, it } from 'vitest';
import { formatEditorState, formatEditorTrail, type EditorState } from './editor-trail';

const idle: EditorState = {
  focus: 'textarea.inputarea in debug-editor',
  viewport: '400x300 at 10,20',
  lines: '1-16',
  enabled: [],
  disabled: [],
  status: 'running',
  running: [],
};
const paused: EditorState = { ...idle, focus: 'body', enabled: [1, 3], status: 'paused at acts:1', running: ['back'] };

describe('formatEditorState', () => {
  it('names the focus, the viewport, the lines in view, the breakpoints, the status and the running actions', () => {
    expect(formatEditorState(paused)).toBe(
      'focus body | viewport 400x300 at 10,20 | lines 1-16 | breakpoints enabled 1, 3 disabled none' +
        ' | paused at acts:1 | running actions back',
    );
  });

  it('says when the editor has no viewport or no lines', () => {
    expect(formatEditorState({ ...idle, viewport: null, lines: null })).toBe(
      'focus textarea.inputarea in debug-editor | no viewport | no lines | breakpoints enabled none disabled none' +
        ' | running | running actions none',
    );
  });
});

describe('formatEditorTrail', () => {
  it('lists each event with the state after it, and the state 200 ms later only when it differs', () => {
    expect(
      formatEditorTrail([
        {
          at: 0.05,
          event: 'pointerdown at 20,30 on div.glyph-margin in debug-editor (margin)',
          after: idle,
          later: idle,
        },
        { at: 0.4, event: 'keydown "3"', after: idle, later: paused },
      ]),
    ).toEqual([
      '  +0.05s pointerdown at 20,30 on div.glyph-margin in debug-editor (margin)',
      `      then: ${formatEditorState(idle)}`,
      '  +0.40s keydown "3"',
      `      then: ${formatEditorState(idle)}`,
      `      200 ms later: ${formatEditorState(paused)}`,
    ]);
  });

  it('marks a state the page had no time to read', () => {
    expect(formatEditorTrail([{ at: 1, event: 'keydown "Enter"', after: null, later: null }])).toEqual([
      '  +1.00s keydown "Enter"',
      '      then: not read',
    ]);
  });

  it('says when nothing happened', () => {
    expect(formatEditorTrail([])).toEqual(['  no pointer, key or focus event']);
  });
});
