import { OLD_SAVES } from '../fixtures/old-saves';
import { SAVES_GAME } from '../fixtures/saves-game';
import { SeeStartupFinished } from '../screenplay/common/checks';
import { CloseErrorDialog } from '../screenplay/common/tasks';
import { SeeMainText } from '../screenplay/game/checks';
import { ClickAction, OpenSavesFixture, PressQuickLoad, PressQuickSave } from '../screenplay/game/tasks';
import { SeeQuickSaveFilled, SeeSaveLoadFailed, SeeSlotFilled } from '../screenplay/saves/checks';
import { CancelSavesPanel, LoadFromSlot, OpenSavesPanel, SaveToSlot } from '../screenplay/saves/tasks';
import { SeeShelfLanguage } from '../screenplay/shelf/checks';
import { SwitchShelfLanguage } from '../screenplay/shelf/tasks';
import { StartPlayer } from '../screenplay/support/operate-player';
import { scenario } from '../screenplay/support/scenario';
import { ReplaceStoredSaves } from '../screenplay/support/stored-saves';

const { action: ACTION, text: TEXT } = SAVES_GAME;

scenario("a slot saved by an older player can't be loaded, stays, and the game goes on", async (player) => {
  await player.attemptsTo(
    OpenSavesFixture(),
    ClickAction(ACTION.increment),
    SeeMainText(TEXT.counter(1)),
    OpenSavesPanel(),
    SaveToSlot(1),
    ClickAction(ACTION.increment),
    SeeMainText(TEXT.counter(2)),
    OpenSavesPanel(),
    SeeSlotFilled(1),
    ReplaceStoredSaves(OLD_SAVES.desktopV1),
    LoadFromSlot(1),
    SeeSaveLoadFailed(),
    CloseErrorDialog(),
    SeeMainText(TEXT.counter(2)),
    // The save is still there; loading it again says the same.
    OpenSavesPanel(),
    SeeSlotFilled(1),
    LoadFromSlot(1),
    SeeSaveLoadFailed(),
    CloseErrorDialog(),
    // The game goes on, and a save made now loads.
    ClickAction(ACTION.increment),
    SeeMainText(TEXT.counter(3)),
    OpenSavesPanel(),
    SaveToSlot(1),
    ClickAction(ACTION.increment),
    SeeMainText(TEXT.counter(4)),
    OpenSavesPanel(),
    LoadFromSlot(1),
    SeeMainText(TEXT.counter(3)),
  );
});

scenario("a quicksave of the earlier web player can't be loaded, told in the player's language", async (player) => {
  await player.attemptsTo(
    StartPlayer(),
    SeeStartupFinished(),
    SwitchShelfLanguage('ru-RU'),
    SeeShelfLanguage('ru-RU'),
    OpenSavesFixture(),
    ClickAction(ACTION.increment),
    SeeMainText(TEXT.counter(1)),
    PressQuickSave(),
    // F5 gives no UI feedback and the write is async: settle on the filled quicksave slot before moving on.
    OpenSavesPanel(),
    SeeQuickSaveFilled(),
    CancelSavesPanel(),
    ClickAction(ACTION.increment),
    SeeMainText(TEXT.counter(2)),
    ReplaceStoredSaves(OLD_SAVES.webEngine2),
    PressQuickLoad(),
    SeeSaveLoadFailed('ru-RU'),
    CloseErrorDialog(),
    SeeMainText(TEXT.counter(2)),
  );
});

// The engine reports this failure twice, the second time once the player has answered the game's load.
scenario("an old save the game itself loads can't be loaded, and the game goes on", async (player) => {
  await player.attemptsTo(
    OpenSavesFixture(),
    ClickAction(ACTION.increment),
    SeeMainText(TEXT.counter(1)),
    ClickAction(ACTION.saveNamed),
    ClickAction(ACTION.increment),
    SeeMainText(TEXT.counter(2)),
    ReplaceStoredSaves(OLD_SAVES.desktopV1),
    ClickAction(ACTION.loadNamed),
    SeeSaveLoadFailed(),
    CloseErrorDialog(),
    ClickAction(ACTION.increment),
    SeeMainText(TEXT.counter(3)),
  );
});
