// Used by the target shims (targets/*/scenario.ts): the test runners record the shim as a test's
// location, so the shims add the scenario's own file and line to its failures.

/** The `scenarios/<file>.scenario.ts:<line>` that called the shim; undefined when not found. */
export function scenarioLocation(): string | undefined {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 50;
  const stack = new Error().stack ?? '';
  Error.stackTraceLimit = limit;
  return /(scenarios\/[^\s:()]+\.scenario\.ts):(\d+)/.exec(stack)?.slice(1, 3).join(':');
}

/**
 * Rewrites `error`'s message to `rewrite(message)`, keeping its type, and its stack in step: V8 formats
 * the stack on first access, so it is read before the message changes and the old message in it replaced.
 */
function rewriteMessage(error: Error, rewrite: (message: string) => string): void {
  const original = error.message;
  const stack = error.stack;
  error.message = rewrite(original);
  // A replacer function: a string replacement would expand `$&`-style patterns in the message.
  if (stack?.includes(original)) error.stack = stack.replace(original, () => error.message);
}

/** Adds `text` to the end of `error`'s message, keeping its type and stack. */
export function appendToMessage(error: Error, text: string): void {
  rewriteMessage(error, (message) => `${message}${text}`);
}

/** Runs `body`; a failure's message gets `[<location>] ` in front, keeping its type and stack. */
export async function withLocation(location: string | undefined, body: () => Promise<void>): Promise<void> {
  try {
    await body();
  } catch (error) {
    if (location && error instanceof Error) rewriteMessage(error, (message) => `[${location}] ${message}`);
    throw error;
  }
}
