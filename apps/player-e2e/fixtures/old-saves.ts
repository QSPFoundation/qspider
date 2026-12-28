// Saves of the saves fixture game (saves-game.ts) at COUNTER=1, made by engines whose saves the player's engine
// rejects. Written once by those engines (@qsp/wasm-engine at the version named): the installed one cannot make them.
// Keep this module free of test-framework imports: both runners load it.
import { fileURLToPath } from 'node:url';

const file = (name: string): string => fileURLToPath(new URL(`./old-saves/${name}`, import.meta.url));

export const OLD_SAVES = {
  /** Engine 1.5.1 (QSP 5.9.0), which desktop v1.3.1 ships. */
  desktopV1: file('qsp-5.9.0.sav'),
  /** Engine 2.0.0, which the web player had before 3.0.0: its header names QSP 5.9.6, as today's saves do. */
  webEngine2: file('engine-2.0.0.sav'),
} as const;
