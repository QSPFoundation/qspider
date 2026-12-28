// The page side of editor-trail.ts. Like key-defaults.ts it writes only its own store; the functions are serialised
// into the page (self-contained, plain data back) and run only through scriptResult.
import type { EditorState, TrailEntry } from './editor-trail';

type TrailStore = { start: number; entries: TrailEntry[] };

/** Starts a fresh recording; the listeners are added once per page load (capture phase, on window). */
export function installEditorTrail(): boolean {
  const page = window as unknown as { __e2eEditorTrail?: TrailStore };
  const listening = page.__e2eEditorTrail !== undefined;
  page.__e2eEditorTrail = { start: performance.now(), entries: [] };
  if (listening) return true;

  const describe = (element: Element | null): string => {
    if (!element) return 'nothing';
    const marked = element.closest('[data-qa], [data-qsp]');
    const marker = marked ? (marked.getAttribute('data-qa') ?? `qsp:${marked.getAttribute('data-qsp') ?? ''}`) : null;
    const name = `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
    const region = element.closest('.margin') ? ' (margin)' : element.closest('.lines-content') ? ' (text)' : '';
    return `${name}${marker ? ` in ${marker}` : ''}${region}`;
  };
  const state = (): EditorState => {
    const active = document.activeElement;
    const editor = document.querySelector('[data-qa="debug-editor"]');
    const rect = editor?.querySelector('.overflow-guard')?.getBoundingClientRect();
    const lines: number[] = [];
    const enabled: number[] = [];
    const disabled: number[] = [];
    for (const margin of editor?.querySelectorAll('.margin-view-overlays > div') ?? []) {
      const line = Number(margin.querySelector('.line-numbers')?.textContent?.trim());
      if (!Number.isFinite(line) || line === 0) continue;
      lines.push(line);
      if (margin.querySelector('.qsp-breakpoint-margin-enabled')) enabled.push(line);
      if (margin.querySelector('.qsp-breakpoint-margin-disabled')) disabled.push(line);
    }
    const byNumber = (a: number, b: number) => a - b;
    lines.sort(byNumber);
    const execution = document.querySelector('[data-qa="debug-current-execution"]');
    const location = execution?.getAttribute('data-location');
    const status = document.querySelector('[data-qa="debug-status"]')?.getAttribute('data-state') ?? 'no status';
    return {
      focus: !active || active === document.body ? 'body' : describe(active),
      viewport: rect
        ? `${Math.round(rect.width)}x${Math.round(rect.height)} at ${Math.round(rect.x)},${Math.round(rect.y)}`
        : null,
      lines: lines.length ? `${lines[0]}-${lines[lines.length - 1]}` : null,
      enabled: enabled.sort(byNumber),
      disabled: disabled.sort(byNumber),
      status: location ? `${status} at ${location}:${execution?.getAttribute('data-line') ?? '?'}` : status,
      running: [...document.querySelectorAll('[data-qa="debug-current-action"][data-running="true"]')].map(
        (element) => element.getAttribute('data-action') ?? '',
      ),
    };
  };
  const record = (event: string): void => {
    const store = page.__e2eEditorTrail;
    if (!store) return;
    const entry: TrailEntry = {
      at: Math.round(performance.now() - store.start) / 1000,
      event,
      after: null,
      later: null,
    };
    store.entries.push(entry);
    setTimeout(() => (entry.after = state()), 0);
    setTimeout(() => (entry.later = state()), 200);
  };
  window.addEventListener(
    'pointerdown',
    (event) => {
      const x = Math.round(event.clientX);
      const y = Math.round(event.clientY);
      record(`pointerdown at ${x},${y} on ${describe(event.target instanceof Element ? event.target : null)}`);
    },
    true,
  );
  window.addEventListener('keydown', (event) => record(`keydown ${JSON.stringify(event.key)}`), true);
  window.addEventListener(
    'focusin',
    (event) => record(`focusin ${describe(event.target instanceof Element ? event.target : null)}`),
    true,
  );
  return true;
}

/** The entries recorded since installEditorTrail, or null when it has not run on this page load. */
export function readEditorTrail(): TrailEntry[] | null {
  return (window as unknown as { __e2eEditorTrail?: TrailStore }).__e2eEditorTrail?.entries ?? null;
}
