// Drives the native file dialog that the desktop "Open game" button opens. It is a window outside
// the webview, so WebDriver cannot reach it; the OS accessibility API can.
// - Linux: the GTK file chooser through AT-SPI, atspi/dialog.py. Runs need an AT-SPI bus in the
//   session and GTK on X11, which run-desktop-e2e.mjs provides (see README, "Desktop runs on Linux").
// - Windows: the IFileOpenDialog through UI Automation, uia/dialog.ps1, limited to a dialog of the
//   app's own processes (the tree under the worker's tauri-driver).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { desktopPlatform } from './platform';
import { driverPid } from './platform/env';

const ATSPI_SCRIPT = fileURLToPath(new URL('./atspi/dialog.py', import.meta.url));
const UIA_SCRIPT = fileURLToPath(new URL('./uia/dialog.ps1', import.meta.url));
// How long a driver waits for the dialog (and its file field), and then for its next step (AT-SPI:
// the location entry; UI Automation: the dialog closing, within half of it). A dialog that never
// shows fails after 10s with the driver's message; a driver stuck in an accessibility call is killed.
// Either way the open fails well inside the 45s scenario timeout.
const DIALOG_WAIT_S = 10;
// Linux: the kill timer runs from the spawn, both waits plus a margin.
const KILL_AFTER_MS = (2 * DIALOG_WAIT_S + 2) * 1000;
// Windows: a cold PowerShell start plus Add-Type (UIAutomation, and C# it compiles) took most of a
// spawn-based budget on a CI runner. dialog.ps1 prints READY_LINE on stdout once it is set up: the
// start-up is bounded on its own, and the drive (the dialog wait, then half of it for the close) is
// timed from that line.
const STARTUP_MAX_MS = 20_000;
const DRIVE_MAX_MS = (1.5 * DIALOG_WAIT_S + 2) * 1000;

/** The line dialog.ps1 prints on stdout once UI Automation and its Win32 helpers are loaded. */
const READY_LINE = 'READY';
/** The stage READY_LINE counts as in driverStages. */
const READY_STAGE = 'ready';

/**
 * The steps a driver reported on stdout, in order: each complete `STAGE <name>` line gives `name`, and
 * READY_LINE gives READY_STAGE (a leading UTF-8 BOM and a trailing CR are ignored; other lines are skipped).
 */
export function driverStages(stdout: string): string[] {
  const lines = stdout.replace(/^\uFEFF/, '').split('\n');
  lines.pop(); // the last piece is not a complete line yet
  return lines.flatMap((raw) => {
    const line = raw.trim();
    if (line === READY_LINE) return [READY_STAGE];
    const stage = /^STAGE (\S+)$/.exec(line)?.[1];
    return stage ? [stage] : [];
  });
}

/** A step of a driver run, `ms` after its spawn. */
export interface DriverStage {
  name: string;
  ms: number;
}

/**
 * One line for the E2E output, printed for every run so slow steps show in passing runs too:
 * `Native file dialog timeline: started +1.20s | uia +3.41s | ready +6.02s | dialog +6.50s | done +7.11s`.
 * The last entry is how the run ended (done, failed, killed or error).
 */
export function formatDialogTimeline(stages: DriverStage[], end: DriverStage): string {
  const parts = [...stages, end].map(({ name, ms }) => `${name} +${(ms / 1000).toFixed(2)}s`);
  return `Native file dialog timeline: ${parts.join(' | ')}`;
}

/** The driver command for this OS: [executable, args]. */
function driverCommand(path: string): [string, string[]] {
  if (process.platform !== 'win32') {
    // -I: isolated mode, so nothing from the working directory or user site shadows the driver's imports.
    return ['python3', ['-I', ATSPI_SCRIPT, 'open', path, String(DIALOG_WAIT_S)]];
  }
  const appPids = desktopPlatform()
    .appProcesses(driverPid())
    .map((p) => p.pid);
  if (appPids.length === 0) throw new Error('no app process runs under tauri-driver');
  return [
    'powershell',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      UIA_SCRIPT,
      '-Path',
      path,
      '-WaitSeconds',
      String(DIALOG_WAIT_S),
      '-AppPids',
      appPids.join(','),
    ],
  ];
}

/** The driver's stderr as trimmed, non-empty lines, without the BOM a UTF-8 console stream may start with. */
function stderrLines(stderr: string): string[] {
  return stderr
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** Lines starting with '|' are details after the message (dialog.ps1's UIA tree dump, dialog.py's traceback), not the message. */
const isDetail = (line: string) => line.startsWith('|');

/**
 * The driver's failure, from its stderr. A driver's own failure is one line (dialog.py's fail,
 * dialog.ps1's Fail), maybe followed by detail lines. Otherwise on Linux the last line is kept (a
 * Python traceback ends with the error); on Windows a PowerShell error record (e.g. a parse error)
 * starts with its message and carries a FullyQualifiedErrorId, so those two are kept.
 */
export function driverFailure(stderr: string, platform: NodeJS.Platform): string {
  const lines = stderrLines(stderr).filter((line) => !isDetail(line));
  if (lines.length <= 1 || platform !== 'win32') return lines.pop() ?? '';
  const id = lines.map((line) => /FullyQualifiedErrorId\s*:\s*(.+)$/.exec(line)?.[1]).find(Boolean);
  return id ? `${lines[0]} (${id})` : lines[0];
}

/** The driver's detail lines (dialog.ps1's UIA tree dump on a dialog it could not drive), in order. */
export function driverDetails(stderr: string): string[] {
  return stderrLines(stderr).filter(isDetail);
}

/** A driver the harness stopped: `reason` says which bound it passed. */
class DriverKilled extends Error {}

/** How a driver run ended: its timeline line (formatDialogTimeline) and its failure, if any. */
interface DriverRun {
  timeline: string;
  /** Undefined when the driver exited 0. */
  error?: unknown;
}

/**
 * Runs the driver. `readyGated` (Windows): the kill timer starts at READY_LINE, after a start-up bound of its
 * own; otherwise it runs from the spawn. On failure `error` is a DriverKilled when stopped, a spawn error, or
 * an Error with `{ stderr }` on a non-zero exit.
 */
function runDriver(command: string, args: string[], readyGated: boolean): Promise<DriverRun> {
  return new Promise((resolve) => {
    const started = Date.now();
    const since = () => Date.now() - started;
    const stages: DriverStage[] = [];
    const child = spawn(command, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    let killed: string | undefined;
    let settled = false;
    const settle = (end: string, error?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ timeline: formatDialogTimeline(stages, { name: end, ms: since() }), error });
    };
    const killAfter = (ms: number, reason: string) =>
      setTimeout(() => {
        killed = reason;
        child.kill();
      }, ms);
    let timer = readyGated
      ? killAfter(STARTUP_MAX_MS, `the driver did not get ready within ${STARTUP_MAX_MS / 1000}s`)
      : killAfter(KILL_AFTER_MS, `the driver did not finish within ${KILL_AFTER_MS / 1000}s`);
    let ready = !readyGated;
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
      // Each stage is stamped when its line arrives.
      for (const name of driverStages(stdout).slice(stages.length)) stages.push({ name, ms: since() });
      if (ready || !stages.some((stage) => stage.name === READY_STAGE)) return;
      ready = true;
      clearTimeout(timer);
      timer = killAfter(DRIVE_MAX_MS, `the driver did not finish within ${DRIVE_MAX_MS / 1000}s of getting ready`);
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('error', (error) => settle('error', error));
    child.on('close', (code) => {
      if (killed !== undefined) settle('killed', new DriverKilled(killed));
      else if (code === 0) settle('done');
      else settle('failed', Object.assign(new Error(`${command} exited with code ${String(code)}`), { stderr }));
    });
  });
}

/** The error for a failed driver run: the driver's message, its details, then the run's timeline. */
function driverError(error: unknown, timeline: string): Error {
  if (error instanceof DriverKilled) return new Error([`Native file dialog: ${error.message}`, timeline].join('\n'));
  const { stderr } = error as { stderr?: unknown };
  const message = error instanceof Error ? error.message : String(error);
  const details = driverDetails(String(stderr ?? ''));
  const failure = driverFailure(String(stderr ?? ''), process.platform) || message;
  // The details (the dialog's UIA tree, dialog.py's traceback) go into the error, so the failure explains itself.
  return new Error([`Native file dialog: ${failure}`, ...details, timeline].join('\n'));
}

/** Chooses `path` in the open native file dialog and confirms; fails with the dialog driver's message. */
export async function pickFileInNativeDialog(path: string): Promise<void> {
  let command: string;
  let args: string[];
  try {
    [command, args] = driverCommand(path);
  } catch (error) {
    throw new Error(`Native file dialog: ${error instanceof Error ? error.message : String(error)}`);
  }
  const { timeline, error } = await runDriver(command, args, process.platform === 'win32');
  console.log(timeline);
  if (error !== undefined) throw driverError(error, timeline);
}
