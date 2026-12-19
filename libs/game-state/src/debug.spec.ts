import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canStep$,
  debugActions,
  debuggerUIState$,
  persistDockPosition,
  persistPanelSize,
  debugState$,
  matchesBreakpoint,
  readDebuggerUiState,
  type DebugBreakpoint,
  type DebugRecord,
} from './debug';

const storageOf = (items: Record<string, string>) => ({
  getItem: (key: string) => (key in items ? items[key] : null),
});

const DEFAULT_UI = { isPanelOpen: false, dockPosition: 'bottom', size: { width: 600, height: 400 } };

const record = (over: Partial<DebugRecord> = {}): DebugRecord => ({
  code: 'x = 1',
  loc: 'start',
  line: 1,
  localLine: 0,
  actIndex: -1,
  ...over,
});

const initialState = debugState$.value;
const initialUi = debuggerUIState$.value;

beforeEach(() => {
  debugState$.set(initialState);
  // Through the public close path: it resets the module state behind the panel (the remembered debug mode,
  // watching), so no test depends on the one before it.
  debuggerUIState$.update((s) => ({ ...s, isPanelOpen: true }));
  debugActions.closeDebugPanel();
  debugState$.set(initialState);
  debuggerUIState$.set(initialUi);
});

/** The panel open, without the open action's engine side (pausing works only while it is open). */
const panelOpen = (): void => debuggerUIState$.update((s) => ({ ...s, isPanelOpen: true }));

describe('readDebuggerUiState', () => {
  it('returns the defaults without storage', () => {
    expect(readDebuggerUiState(null)).toEqual(DEFAULT_UI);
  });

  it('returns the defaults for empty storage', () => {
    expect(readDebuggerUiState(storageOf({}))).toEqual(DEFAULT_UI);
  });

  it('restores a saved dock position and size', () => {
    const storage = storageOf({
      'qsp-debugger-dock-position': 'right',
      'qsp-debugger-size': '{"width":300,"height":500}',
    });
    expect(readDebuggerUiState(storage)).toEqual({
      isPanelOpen: false,
      dockPosition: 'right',
      size: { width: 300, height: 500 },
    });
  });

  it('falls back to the defaults when storage throws', () => {
    const storage = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(readDebuggerUiState(storage)).toEqual(DEFAULT_UI);
  });

  it('falls back to the default size for the stored text "null" (D19)', () => {
    expect(readDebuggerUiState(storageOf({ 'qsp-debugger-size': 'null' })).size).toEqual({ width: 600, height: 400 });
  });

  it('falls back to the default size for unparsable text (D19)', () => {
    expect(readDebuggerUiState(storageOf({ 'qsp-debugger-size': 'abc' })).size).toEqual({ width: 600, height: 400 });
  });

  it('falls back to the default size for a zero or negative width or height', () => {
    expect(readDebuggerUiState(storageOf({ 'qsp-debugger-size': '{"width":0,"height":300}' })).size).toEqual({
      width: 600,
      height: 400,
    });
    expect(readDebuggerUiState(storageOf({ 'qsp-debugger-size': '{"width":300,"height":-1}' })).size).toEqual({
      width: 600,
      height: 400,
    });
  });

  it('falls back to the default size when the numbers are missing (D19)', () => {
    expect(readDebuggerUiState(storageOf({ 'qsp-debugger-size': '{"width":"wide"}' })).size).toEqual({
      width: 600,
      height: 400,
    });
  });

  it('falls back to the bottom dock for an unknown dock string (D19)', () => {
    expect(readDebuggerUiState(storageOf({ 'qsp-debugger-dock-position': 'abc' })).dockPosition).toBe('bottom');
  });

  it('keeps a valid dock when the size is invalid (D19)', () => {
    const state = readDebuggerUiState(storageOf({ 'qsp-debugger-dock-position': 'left', 'qsp-debugger-size': 'null' }));
    expect(state.dockPosition).toBe('left');
  });
});

describe('matchesBreakpoint', () => {
  const bp = (over: Partial<DebugBreakpoint> = {}): DebugBreakpoint => ({
    id: 'bp-1',
    location: 'start',
    enabled: true,
    ...over,
  });

  it('matches a location-wide breakpoint on any line', () => {
    expect(matchesBreakpoint(bp(), record({ line: 7 }))).toBe(true);
  });

  it('does not match another location', () => {
    expect(matchesBreakpoint(bp(), record({ loc: 'other' }))).toBe(false);
  });

  it('does not match a disabled breakpoint', () => {
    expect(matchesBreakpoint(bp({ enabled: false }), record())).toBe(false);
  });

  it('requires the same line when the breakpoint has one', () => {
    expect(matchesBreakpoint(bp({ line: 3 }), record({ line: 3 }))).toBe(true);
    expect(matchesBreakpoint(bp({ line: 3 }), record({ line: 4 }))).toBe(false);
  });

  it('requires the same action index when the breakpoint has one', () => {
    expect(matchesBreakpoint(bp({ actionIndex: 0 }), record({ actIndex: 0 }))).toBe(true);
    expect(matchesBreakpoint(bp({ actionIndex: 0 }), record({ actIndex: 1 }))).toBe(false);
  });

  // An action's lines are numbered from 1 within its own code, so line 2 of the location is not line 2 of an action.
  it('matches a line of the location code only in the location code, not the same line of an action', () => {
    expect(matchesBreakpoint(bp({ line: 2 }), record({ line: 2, actIndex: -1 }))).toBe(true);
    expect(matchesBreakpoint(bp({ line: 2 }), record({ line: 2, actIndex: 0 }))).toBe(false);
  });

  it('matches a location-wide breakpoint in the actions of the location too', () => {
    expect(matchesBreakpoint(bp(), record({ line: 2, actIndex: 1 }))).toBe(true);
  });

  it('a line breakpoint does not fire for a step placed outside the location', () => {
    expect(matchesBreakpoint(bp({ line: 3 }), record({ line: 3 }), 'action')).toBe(false);
    expect(matchesBreakpoint(bp({ line: 3 }), record({ line: 3 }), 'code')).toBe(false);
    expect(matchesBreakpoint(bp({ line: 3 }), record({ line: 3 }), 'location')).toBe(true);
  });

  it('a line breakpoint of a base action does not fire for code run from its line', () => {
    expect(matchesBreakpoint(bp({ line: 3, actionIndex: 0 }), record({ line: 3, actIndex: 0 }), 'location')).toBe(true);
    expect(matchesBreakpoint(bp({ line: 3, actionIndex: 0 }), record({ line: 3, actIndex: 0 }), 'code')).toBe(false);
  });

  it('a step of code run from a breakpoint line is placed as code and does not stop there', () => {
    panelOpen();
    debugActions.addBreakpoint({ location: 'start', line: 2, enabled: true });
    debugActions.setCurrentRecord(record({ line: 2, localLine: 1, code: 'Y = 2' }), () => undefined);
    expect(debugState$.value).toMatchObject({ isPaused: false, stepPlace: 'code' });
  });

  it('a location breakpoint still fires for a step placed in an action', () => {
    expect(matchesBreakpoint(bp(), record({ line: 3 }), 'action')).toBe(true);
  });
});

describe('breakpoints', () => {
  it('adds a breakpoint with a generated id', () => {
    debugActions.addBreakpoint({ location: 'start', line: 2, enabled: true });
    const [added] = debugState$.value.breakpoints;
    expect(added).toMatchObject({ location: 'start', line: 2, enabled: true });
    expect(added.id).toMatch(/^bp-\d+-[a-z0-9]+$/);
  });

  it('removes a breakpoint by id', () => {
    debugActions.addBreakpoint({ location: 'a', enabled: true });
    debugActions.addBreakpoint({ location: 'b', enabled: true });
    const [a] = debugState$.value.breakpoints;
    debugActions.removeBreakpoint(a.id);
    expect(debugState$.value.breakpoints.map((b) => b.location)).toEqual(['b']);
  });

  it('toggles only the chosen breakpoint', () => {
    debugActions.addBreakpoint({ location: 'a', enabled: true });
    debugActions.addBreakpoint({ location: 'b', enabled: true });
    const [a] = debugState$.value.breakpoints;
    debugActions.toggleBreakpoint(a.id);
    expect(debugState$.value.breakpoints.map((b) => b.enabled)).toEqual([false, true]);
    debugActions.toggleBreakpoint(a.id);
    expect(debugState$.value.breakpoints.map((b) => b.enabled)).toEqual([true, true]);
  });

  it('clears every breakpoint', () => {
    debugActions.addBreakpoint({ location: 'a', enabled: true });
    debugActions.clearAllBreakpoints();
    expect(debugState$.value.breakpoints).toEqual([]);
  });
});

describe('records and history', () => {
  beforeEach(panelOpen);

  it('keeps only the last 100 history records', () => {
    debugState$.update((s) => ({ ...s, isPaused: true }));
    for (let i = 0; i < 105; i++) debugActions.setCurrentRecord(record({ line: i }), () => undefined);
    const history = debugState$.value.executionHistory;
    expect(history).toHaveLength(100);
    expect(history[0].line).toBe(5);
    expect(history[99].line).toBe(104);
  });

  it('pauses on a matching breakpoint and keeps a resume function that resumes the engine', () => {
    debugActions.addBreakpoint({ location: 'start', line: 1, enabled: true });
    let calls = 0;
    debugActions.setCurrentRecord(record(), () => {
      calls++;
    });
    expect(debugState$.value.isPaused).toBe(true);
    debugState$.value.resumeFunction?.();
    expect(calls).toBe(1);
  });

  it('clears the execution history', () => {
    debugActions.setCurrentRecord(record(), () => undefined);
    debugActions.clearExecutionHistory();
    expect(debugState$.value.executionHistory).toEqual([]);
  });

  it('a pause stops at the next step: the first line of code the player runs, placed as code', () => {
    debugActions.pauseExecution();
    debugActions.setCurrentRecord(record({ code: 'GT "x"', loc: '', line: 0, localLine: 1 }), () => undefined);
    expect(debugState$.value).toMatchObject({ isPaused: true, stepPlace: 'code', codeView: { kind: 'step-code' } });
  });
});

describe('execution control', () => {
  beforeEach(() => {
    panelOpen();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('runs the resume function on a later tick, once, and clears it', () => {
    let calls = 0;
    debugActions.setCurrentRecord(record(), () => {
      calls++;
    });
    // no breakpoint, not paused: setCurrentRecord resumed already
    expect(calls).toBe(0);
    expect(debugState$.value.resumeFunction).toBeNull();
    vi.runAllTimers();
    expect(calls).toBe(1);
  });

  it('stays paused until stepped, then resumes one record', () => {
    debugActions.pauseExecution();
    let calls = 0;
    debugActions.setCurrentRecord(record(), () => {
      calls++;
    });
    vi.runAllTimers();
    expect(calls).toBe(0);
    debugActions.stepExecution();
    vi.runAllTimers();
    expect(calls).toBe(1);
  });

  it('resumeExecution unpauses and runs the pending resume', () => {
    debugActions.pauseExecution();
    let calls = 0;
    debugActions.setCurrentRecord(record(), () => {
      calls++;
    });
    debugActions.resumeExecution();
    expect(debugState$.value.isPaused).toBe(false);
    vi.runAllTimers();
    expect(calls).toBe(1);
  });

  it('disableDebug unpauses, drops the record and releases the pending resume', () => {
    debugActions.enableDebug();
    debugActions.pauseExecution();
    let calls = 0;
    debugActions.setCurrentRecord(record(), () => {
      calls++;
    });
    debugActions.disableDebug();
    vi.runAllTimers();
    expect(debugState$.value).toMatchObject({ isEnabled: false, isPaused: false, currentRecord: null });
    expect(calls).toBe(1);
  });
});

describe('locations', () => {
  it('stores the location list', () => {
    debugActions.setLocations(['a', 'b']);
    expect(debugState$.value.locations).toEqual(['a', 'b']);
  });

  it('selectLocation resets the target line', () => {
    debugActions.selectLocationWithLine('a', 5);
    debugActions.selectLocation('b');
    expect(debugState$.value).toMatchObject({ selectedLocation: 'b', targetLine: null });
  });

  it('selectLocationWithLine sets both', () => {
    debugActions.selectLocationWithLine('a', 5);
    expect(debugState$.value).toMatchObject({ selectedLocation: 'a', targetLine: 5 });
  });
});

describe('event log', () => {
  it('drops function arguments and keeps the rest', () => {
    debugActions.logEvent('click', 1, () => undefined, 'x');
    expect(debugState$.value.eventLog[0].args).toEqual([1, 'x']);
    expect(debugState$.value.eventLog[0].event).toBe('click');
  });

  it('gives each entry an id and a timestamp', () => {
    debugActions.logEvent('e');
    const [entry] = debugState$.value.eventLog;
    expect(entry.id).toMatch(/^event-\d+-[a-z0-9]+$/);
    expect(typeof entry.timestamp).toBe('number');
  });

  it('keeps only the last 200 entries', () => {
    for (let i = 0; i < 205; i++) debugActions.logEvent(`e${i}`);
    const log = debugState$.value.eventLog;
    expect(log).toHaveLength(200);
    expect(log[0].event).toBe('e5');
    expect(log[199].event).toBe('e204');
  });

  it('clears the log', () => {
    debugActions.logEvent('e');
    debugActions.clearEventLog();
    expect(debugState$.value.eventLog).toEqual([]);
  });

  it('toggles auto-pause on links', () => {
    debugActions.toggleAutoPauseOnLinks();
    expect(debugState$.value.autoPauseOnLinks).toBe(true);
    debugActions.toggleAutoPauseOnLinks();
    expect(debugState$.value.autoPauseOnLinks).toBe(false);
  });
});

describe('enable and canStep$', () => {
  it('enableDebug turns debugging on', () => {
    debugActions.enableDebug();
    expect(debugState$.value.isEnabled).toBe(true);
  });

  it('canStep$ is true only while a resume function is pending', () => {
    const seen: boolean[] = [];
    const unsubscribe = canStep$.subscribe((value) => void seen.push(value));
    debugActions.pauseExecution();
    debugActions.setCurrentRecord(record(), () => undefined);
    debugActions.stepExecution();
    unsubscribe();
    expect(seen).toEqual([true, false]);
  });
});

describe('debugger panel', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('with the panel closed a breakpoint does not pause and the stop resumes', () => {
    debugActions.addBreakpoint({ location: 'start', line: 1, enabled: true });
    let calls = 0;
    debugActions.setCurrentRecord(record(), () => {
      calls++;
    });
    vi.runAllTimers();
    expect(debugState$.value.isPaused).toBe(false);
    expect(calls).toBe(1);
  });

  it('closing the panel while paused releases the stop once and turns debugging off', () => {
    debugActions.openDebugPanel();
    debugActions.enableDebug();
    debugActions.addBreakpoint({ location: 'start', line: 1, enabled: true });
    let calls = 0;
    debugActions.setCurrentRecord(record(), () => {
      calls++;
    });
    expect(debugState$.value.isPaused).toBe(true);
    debugActions.closeDebugPanel();
    vi.runAllTimers();
    expect(debugState$.value).toMatchObject({ isEnabled: false, isPaused: false, resumeFunction: null });
    expect(calls).toBe(1);
    debugActions.stepExecution();
    vi.runAllTimers();
    expect(calls).toBe(1);
  });

  it('reopening turns debugging back on only if it was on', () => {
    debugActions.openDebugPanel();
    debugActions.enableDebug();
    debugActions.closeDebugPanel();
    debugActions.openDebugPanel();
    expect(debugState$.value.isEnabled).toBe(true);
    debugActions.disableDebug();
    debugActions.closeDebugPanel();
    debugActions.openDebugPanel();
    expect(debugState$.value.isEnabled).toBe(false);
  });

  it('opens, closes and toggles the panel', () => {
    debugActions.openDebugPanel();
    expect(debuggerUIState$.value.isPanelOpen).toBe(true);
    debugActions.closeDebugPanel();
    expect(debuggerUIState$.value.isPanelOpen).toBe(false);
    debugActions.toggleDebugPanel();
    expect(debuggerUIState$.value.isPanelOpen).toBe(true);
    debugActions.toggleDebugPanel();
    expect(debuggerUIState$.value.isPanelOpen).toBe(false);
  });

  it('setDockPosition changes only the dock', () => {
    debugActions.setDockPosition('left');
    expect(debuggerUIState$.value).toEqual({ ...DEFAULT_UI, dockPosition: 'left' });
  });

  it('setPanelSize changes only the size', () => {
    debugActions.setPanelSize({ width: 320, height: 240 });
    expect(debuggerUIState$.value).toEqual({ ...DEFAULT_UI, size: { width: 320, height: 240 } });
  });
});

describe('persistence', () => {
  const recorder = () => {
    const calls: [string, string][] = [];
    return { calls, setItem: (key: string, value: string) => void calls.push([key, value]) };
  };

  it('writes the dock position under its key', () => {
    const storage = recorder();
    persistDockPosition(storage, 'right');
    expect(storage.calls).toEqual([['qsp-debugger-dock-position', 'right']]);
  });

  it('writes the size as JSON under its key', () => {
    const storage = recorder();
    persistPanelSize(storage, { width: 320, height: 240 });
    expect(storage.calls).toEqual([['qsp-debugger-size', '{"width":320,"height":240}']]);
  });

  it('ignores missing or throwing storage', () => {
    expect(() => persistDockPosition(null, 'left')).not.toThrow();
    const broken = {
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(() => persistPanelSize(broken, { width: 1, height: 1 })).not.toThrow();
  });
});
