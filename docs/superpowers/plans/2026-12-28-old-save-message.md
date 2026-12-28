# Old Save Message Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A save the engine rejects shows a clear, translated message instead of "Can't load file!" / code 16.

**Architecture:** `save-routing.ts` tracks a save load in progress and the last failed one; a pure function decides whether an engine error is a failed save load. `qsp-api.ts` marks such errors in `qspError$`, and `QspErrorAlert` renders them with its own title and text. All loads go through one helper in `save.ts`.

**Tech Stack:** TypeScript, xoid, React, i18next, Vitest, Serenity/JS on Playwright (web) and WebdriverIO (desktop).

**Spec:** `docs/superpowers/specs/2026-12-28-old-save-message-design.md`

## Global Constraints

- Title key: `This save can't be loaded`. Text key: `It was most likely made in an older version of the player. The save has not been deleted.`
- Translations in `en`, `ru-RU`, `uk-UA`, `zh` (`public/locales/*/translation.json`); keys are the English text.
- No error code, location or line in this message. Every other error keeps today's dialog.
- The stored save is never changed or deleted by a failed load.
- E2E follows the Rules section of `apps/player-e2e/README.md`. Desktop runs one at a time (fixed port 4444).

## Review Focus

- A load started by the game reports the error twice: the message stays, the generic text never replaces it (Task 1 unit, Task 2 E2E).
- Loading the same old save twice in a row: the message shows both times (Task 2).
- A good save loaded after a failed one loads normally (Task 2).
- An error in the game's `$ongload` code during a good load keeps the generic dialog (Task 1 unit).
- A game file that fails to open keeps the generic error (Task 1 unit; existing `game-file-loading` scenario).

---

### Task 1: Recognise and show a failed save load

**Files:**

- Modify: `libs/game-state/src/save-routing.ts`, `save.ts`, `qsp-api.ts`, `index.ts`
- Modify: `libs/renderer/src/qsp-error-alert.tsx`, `public/locales/{en,ru-RU,uk-UA,zh}/translation.json`
- Test: `libs/game-state/src/save-routing.spec.ts`

**Interfaces (produced):**

- `type ErrorPlace = Pick<QspErrorData, 'errorCode' | 'location' | 'actionIndex' | 'line'>`
- `interface SaveLoadState { loading: boolean; failedAt: ErrorPlace | null }`
- `isFailedSaveLoad(error: ErrorPlace, state: SaveLoadState): boolean`
- `trackSaveLoad(load: () => Promise<void>): Promise<void>` and `noteEngineError(error: ErrorPlace): boolean` (true: a failed save load; remembers its place)
- `type PlayerError = QspErrorData & { failedSaveLoad: boolean }`; `qspError$: atom<PlayerError | null>`

- [ ] **Step 1: Write the failing tests** in `save-routing.spec.ts` (`at = (over) => ({ errorCode: 16, location: '', actionIndex: -1, line: 0, ...over })`)

```ts
const idle = { loading: false, failedAt: null };
const loading = { loading: true, failedAt: null };
const place = at({ location: 'room', line: 9 });

expect(isFailedSaveLoad(at({}), loading)).toBe(true);
expect(isFailedSaveLoad(at({}), idle)).toBe(false); // a game file that failed to open
expect(isFailedSaveLoad(at({ errorCode: 12, location: 'ol', line: 1 }), loading)).toBe(false); // $ongload code
expect(isFailedSaveLoad(place, { loading: false, failedAt: place })).toBe(true); // OPENGAME's second report
expect(isFailedSaveLoad(at({ location: 'room', line: 10 }), { loading: false, failedAt: place })).toBe(false);

// trackSaveLoad: loading only while it runs, also when it rejects; a new load forgets the last failure
await trackSaveLoad(async () => expect(noteEngineError(place)).toBe(true));
expect(noteEngineError(place)).toBe(true);
await trackSaveLoad(async () => undefined);
expect(noteEngineError(place)).toBe(false);
await expect(trackSaveLoad(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
expect(noteEngineError(at({}))).toBe(false);
```

- [ ] **Step 2: Run** `pnpm nx test game-state`. Expected: FAIL, `isFailedSaveLoad` is not exported.
- [ ] **Step 3: Implement** the functions in `save-routing.ts`: a match is code 16 and (`loading`, or all four `ErrorPlace` fields equal to `failedAt`).
- [ ] **Step 4: Use them.** `save.ts`: both `loadSave` calls (`restoreFrom`, `quickLoad`) go through one `loadSaveData(data: ArrayBuffer): Promise<void>` that resets the watch baseline and calls `trackSaveLoad`. `qsp-api.ts`: `on('error', (error) => qspError$.set({ ...error, failedSaveLoad: noteEngineError(error) }))`. Export `PlayerError`.
- [ ] **Step 5: Render it.** In `QspErrorAlert`, `failedSaveLoad` shows the title key as `AlertDialog.Title` and the text key as the whole description; the Close button stays.
- [ ] **Step 6: Translate**, next to `Can't load file!`:

| Language | Title                                | Text                                                                                |
| -------- | ------------------------------------ | ----------------------------------------------------------------------------------- |
| `ru-RU`  | Не удалось загрузить это сохранение  | Скорее всего, оно сделано в более старой версии плеера. Само сохранение не удалено. |
| `uk-UA`  | Не вдалося завантажити це збереження | Найімовірніше, його створено у старішій версії плеєра. Саме збереження не видалено. |
| `zh`     | 无法加载此存档                       | 它很可能是由旧版本的播放器创建的。存档未被删除。                                    |

- [ ] **Step 7: Run** `pnpm nx run-many -t test typecheck lint -p game-state renderer`. Expected: PASS.
- [ ] **Step 8: Commit** `feat: say clearly when a save can't be loaded`

### Task 2: E2E with real old saves

**Files:**

- Create: `apps/player-e2e/fixtures/old-saves/{qsp-5.9.0,engine-2.0.0}.sav` (the saves game at `COUNTER=1`, saved by `@qsp/wasm-engine` 1.5.1 and 2.0.0), `apps/player-e2e/fixtures/old-saves.ts`
- Create: `apps/player-e2e/scenarios/old-saves.scenario.ts`
- Modify: `screenplay/support/operate-player.ts`, `targets/web/operate-web-player.ts`, `targets/desktop/operate-desktop-player.ts`, `screenplay/common/{elements,checks,tasks}.ts`, `targets/desktop/shard-timings.json`, `apps/player-e2e/README.md`

**Interfaces:**

- Consumes: the two message keys from Global Constraints, read with `translation('en', key)`.
- Produces: `OLD_SAVES = { desktopV1: string, webEngine2: string }` (absolute paths); `OperatePlayer.replaceStoredSaves(actor, path: string): Promise<void>` and its interaction `ReplaceStoredSaves(path)`; `SeeSaveLoadFailed(): Task`; `CloseErrorAlert(): Task`.

- [ ] **Step 1: Add the fixtures** and `old-saves.ts`, with a comment on how the files were made (they cannot be rebuilt with the installed engine).
- [ ] **Step 2: Add `replaceStoredSaves`**: overwrites the bytes of every stored save, and throws when there is none. Web: `page.evaluate` over IndexedDB `QspiderDatabase` / `gameSaves` (`data`). Desktop: every file in a `saves` folder under `ENV_APP_DATA_DIRS`.
- [ ] **Step 3: Write the scenarios** (each opens with `OpenSavesFixture()` and saves at `COUNTER=1` through the UI, then goes on to 2)

```ts
scenario("a slot saved by an older player can't be loaded, stays, and the game goes on", ...);
// ReplaceStoredSaves(desktopV1), LoadFromSlot(1): SeeSaveLoadFailed, CloseErrorAlert, SeeMainText counter(2);
// OpenSavesPanel, SeeSlotFilled(1), LoadFromSlot(1): SeeSaveLoadFailed again, CloseErrorAlert;
// increment: counter(3); save to slot 1, increment, load slot 1: counter(3)
scenario("a quicksave from the earlier web player can't be loaded", ...);
// ReplaceStoredSaves(webEngine2), PressQuickLoad: SeeSaveLoadFailed, CloseErrorAlert, counter(2)
scenario("a named save the game loads itself can't be loaded", ...);
// 'Save named', ReplaceStoredSaves(desktopV1), 'Load named': SeeSaveLoadFailed, CloseErrorAlert, no alert after it; increment: counter(3)
```

`SeeSaveLoadFailed` checks that the alert contains both texts and not `Can't load file!`.

- [ ] **Step 4: Prove the tests catch the bug:** with Task 1's `on('error')` line temporarily setting `failedSaveLoad: false`, run the web spec. Expected: all three FAIL. Restore the line.
- [ ] **Step 5: Run on web:** `pnpm e2e:web old-saves saves save-hotkeys game-file-loading`. Expected: PASS.
- [ ] **Step 6: Run on desktop:** `pnpm e2e:desktop --spec apps/player-e2e/scenarios/old-saves.scenario.ts --spec apps/player-e2e/scenarios/saves.scenario.ts`. Expected: PASS. Add the measured time to `shard-timings.json`.
- [ ] **Step 7: Final checks:** `pnpm format:check`, and `pnpm nx run-many -t lint typecheck`. Expected: PASS.
- [ ] **Step 8: Commit** `test(e2e): saves from older players show the clear message`, push, open the PR against `main`.
