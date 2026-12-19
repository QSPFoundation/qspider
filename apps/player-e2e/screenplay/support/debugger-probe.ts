// Read in the page by failure-state.ts through page-script.ts's scriptResult: serialised into the page, so it is
// self-contained (no outer names), returns plain data and only reads.

/** What the debugger panel shows (DebuggerState in failure-state.ts), or null while it is closed. */
import type { DebuggerState } from './failure-state';

export function debuggerState(): DebuggerState | null {
  if (!document.querySelector('[data-qa="debug-panel"]')) return null;
  const execution = document.querySelector('[data-qa="debug-current-execution"]');
  // The focused element, named by its own or nearest marked ancestor's data-qa / data-qsp.
  const active = document.activeElement;
  const marked = active?.closest('[data-qa], [data-qsp]');
  const marker = marked ? (marked.getAttribute('data-qa') ?? `qsp:${marked.getAttribute('data-qsp') ?? ''}`) : null;
  const focus =
    !active || active === document.body ? 'body' : `${active.tagName.toLowerCase()}${marker ? ` in ${marker}` : ''}`;
  const main = document.querySelector('[data-qsp="main-content"]')?.textContent ?? null;
  return {
    status: document.querySelector('[data-qa="debug-status"]')?.getAttribute('data-state') ?? null,
    location: execution?.getAttribute('data-location') ?? null,
    line: execution?.getAttribute('data-line') ?? null,
    editorTitle: document.querySelector('[data-qa="debug-editor-title"]')?.textContent?.trim() ?? null,
    runningActions: [...document.querySelectorAll('[data-qa="debug-current-action"][data-running="true"]')].map(
      (element) => element.getAttribute('data-action') ?? '',
    ),
    focus,
    mainTextTail: main === null ? null : main.trim().slice(-120),
  };
}
