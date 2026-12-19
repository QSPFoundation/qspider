import { describe, expect, it } from 'vitest';
import { codeLinesOf, isActionStep, placeStep, settleRun, stepLine, type ActionRun } from './action-run';
import type { DebugRecord } from './debug';

const record = (over: Partial<DebugRecord> = {}): DebugRecord => ({
  code: 'x = 1',
  loc: 'start',
  line: 1,
  localLine: 0,
  actIndex: -1,
  ...over,
});

describe('codeLinesOf', () => {
  it('splits on both line endings', () => {
    expect(codeLinesOf('a\r\nb\nc')).toEqual(['a', 'b', 'c']);
  });
});

describe('stepLine', () => {
  it('is the location line for the location code', () => expect(stepLine(record({ line: 4 }))).toBe(4));
  it('is the local line for code run from a line', () => expect(stepLine(record({ line: 4, localLine: 2 }))).toBe(2));
  it('is the local line for code the player runs (no location)', () =>
    expect(stepLine(record({ loc: '', line: 0, localLine: 1 }))).toBe(1));
});

describe('isActionStep', () => {
  const lines = ['', 'A = 1', '  B = 2', 'C = 3'];
  it('matches a line of the saved action at its local number', () => {
    expect(isActionStep(record({ code: 'A = 1', line: 7, localLine: 2 }), lines)).toBe(true);
  });
  it('matches a line of a placed action at its location number', () => {
    expect(isActionStep(record({ code: 'A = 1', line: 2 }), lines)).toBe(true);
  });
  it('matches several lines, trimmed', () => {
    expect(isActionStep(record({ code: 'B = 2\r\n  C = 3', line: 7, localLine: 3 }), lines)).toBe(true);
  });
  it('does not match other code at that number', () => {
    expect(isActionStep(record({ code: 'A = 2', line: 7, localLine: 2 }), lines)).toBe(false);
  });
  it('does not match past the saved lines', () => {
    expect(isActionStep(record({ code: 'C = 3\nD = 4', line: 7, localLine: 4 }), lines)).toBe(false);
  });
  it('is false for line 0', () => {
    expect(isActionStep(record({ code: '', line: 0 }), [''])).toBe(false);
  });
});

describe('settleRun', () => {
  const run: ActionRun = { index: 0, name: 'x', lines: [], loc: null };
  it('takes the location of its first own step', () =>
    expect(settleRun(run, record({ loc: 'other' }))).toEqual({ ...run, loc: 'other' }));
  it('keeps a settled run as is', () => {
    const settled = { ...run, loc: 'start' };
    expect(settleRun(settled, record({ loc: 'other' }))).toBe(settled);
  });
});

describe('placeStep', () => {
  const detached: ActionRun = {
    index: 1,
    name: 'detached',
    lines: ['', '', 'DETACHED = 1', "$NOTE = 'two", "lines'"],
    loc: 'acts',
  };
  it('is location for the location code without a run', () =>
    expect(placeStep(record({ loc: 'acts', line: 3 }), null)).toBe('location'));
  it('is code for code run from a line without a run (a DYNAMIC)', () =>
    expect(placeStep(record({ loc: 'acts', line: 3, localLine: 1 }), null)).toBe('code'));
  it('is code for code the player runs', () =>
    expect(placeStep(record({ loc: '', line: 0, localLine: 1 }), null)).toBe('code'));
  it('is location for a base action step', () =>
    expect(placeStep(record({ loc: 'acts', line: 3, code: 'DETACHED = 1', actIndex: 0 }), detached)).toBe('location'));
  it('is location for the location code during a run, even a line the action shares (a gt back into it)', () =>
    expect(placeStep(record({ loc: 'acts', line: 3, code: 'DETACHED = 1' }), detached)).toBe('location'));
  it('is action when the step is the saved line in its own block', () =>
    expect(placeStep(record({ loc: 'acts', line: 9, localLine: 3, code: ' DETACHED = 1' }), detached)).toBe('action'));
  it('is action for a whole multi-line statement', () =>
    expect(placeStep(record({ loc: 'acts', line: 9, localLine: 4, code: "$NOTE = 'two\r\nlines'" }), detached)).toBe(
      'action',
    ));
  it('is code when the block is not the action (a DYNAMIC inside it)', () =>
    expect(placeStep(record({ loc: 'acts', line: 9, localLine: 3, code: 'OTHER' }), detached)).toBe('code'));
  it('is code in another location', () =>
    expect(placeStep(record({ loc: 'helper', line: 9, localLine: 3, code: 'DETACHED = 1' }), detached)).toBe('code'));
  it('is code before the run settles', () =>
    expect(
      placeStep(record({ loc: 'acts', line: 9, localLine: 3, code: 'DETACHED = 1' }), { ...detached, loc: null }),
    ).toBe('code'));
});
