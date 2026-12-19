// Windows: keeping the app's WebView2 profile between scenarios (fresh-app.ts). WebView2 holds a brand-new
// profile's first request 0.3 s to 16 s on CI and an existing one's never, so instead of deleting the profile,
// the runner has the running app clear its browsing data (the debug-only e2e_clear_webview_data command: the
// webview goes to about:blank first, so no app code is left to write after the clear, then to
// about:blank#cleared or #failed, with each step's time or the failed step) and keeps the profile folder while it empties the rest of the app data dirs.
// Pure, so it is unit tested; fresh-app.ts does the WebDriver and file system work.
import { win32 } from 'node:path';

/** The folder WebView2 keeps its profile in, inside the user data folder the session gives it. */
export const WEBVIEW_PROFILE_DIR = 'EBWebView';

/** Where the webview ends up once e2e_clear_webview_data is done (src-tauri/src/e2e.rs clear_outcome_url), before its fields. */
const CLEARED_PREFIX = 'about:blank#cleared';
const CLEAR_FAILED_PREFIX = 'about:blank#failed';

/** What the webview's URL says about the clear: done, failed, or not over yet, and the fields the app put in it. */
export interface ClearReport {
  outcome: 'cleared' | 'failed' | 'pending';
  /** `blank` and `clear` (ms) when cleared; `stage`, `blank` (ms or -) and `detail` (decoded) when failed. */
  fields: Record<string, string>;
}

/** `;key=value` fields after a prefix; a value that does not decode is kept as it is. */
function reportFields(rest: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const part of rest.split(';')) {
    const at = part.indexOf('=');
    if (at <= 0) continue;
    const value = part.slice(at + 1);
    try {
      fields[part.slice(0, at)] = decodeURIComponent(value);
    } catch {
      fields[part.slice(0, at)] = value;
    }
  }
  return fields;
}

/** Reads the URL the app goes to when the clear is done (an older app without fields reads as well). */
export function clearReport(url: string): ClearReport {
  for (const [prefix, outcome] of [
    [CLEARED_PREFIX, 'cleared'],
    [CLEAR_FAILED_PREFIX, 'failed'],
  ] as const) {
    if (url === prefix || url.startsWith(`${prefix};`))
      return { outcome, fields: reportFields(url.slice(prefix.length)) };
  }
  return { outcome: 'pending', fields: {} };
}

const seconds = (ms: string | undefined): string =>
  ms === undefined || ms === '-' || Number.isNaN(Number(ms)) ? '-' : `${(Number(ms) / 1000).toFixed(2)}s`;

/**
 * One line for the E2E output per clear, so a slow step shows in passing runs too:
 * `WebView2 data clear: cleared | blank 0.12s | clear 0.34s | total 0.71s` or
 * `WebView2 data clear: failed at blank-timeout (http://tauri.localhost/) | blank - | total 10.70s`.
 * `totalMs` is the runner's own time from the command to the outcome.
 */
export function formatClearReport(report: ClearReport, totalMs: number): string {
  const { outcome, fields } = report;
  const total = `total ${(totalMs / 1000).toFixed(2)}s`;
  if (outcome === 'cleared') {
    return `WebView2 data clear: cleared | blank ${seconds(fields['blank'])} | clear ${seconds(fields['clear'])} | ${total}`;
  }
  const detail = fields['detail'] ? ` (${fields['detail']})` : '';
  const at = outcome === 'failed' ? `failed at ${fields['stage'] ?? 'an unnamed step'}${detail}` : 'not done';
  return `WebView2 data clear: ${at} | blank ${seconds(fields['blank'])} | ${total}`;
}

/** The WebView2 profile folder of a session's user data folder (its `tauri:options.webviewOptions`). */
export function webviewProfileDir(userDataFolder: string): string {
  return win32.join(userDataFolder, WEBVIEW_PROFILE_DIR);
}

/**
 * The name of the entry of `dir` that emptying it must keep: `keep`'s own name when `keep` is directly inside
 * `dir` (Windows paths: case-insensitive, either separator), otherwise null (empty `dir` entirely).
 */
export function keptEntry(dir: string, keep: string | undefined): string | null {
  if (!keep) return null;
  const parent = win32.dirname(win32.normalize(keep));
  return parent.toLowerCase() === win32.normalize(dir).replace(/\\$/, '').toLowerCase()
    ? win32.basename(win32.normalize(keep))
    : null;
}
