# Message for a save that can't be loaded

## Why

qSpider 2.0.0 uses QSP 5.9.6, which rejects every save made by the engines before it, by design. The break is
accepted (no converter). Today the player only sees "Can't load file!" with error code 16, which does not say what
happened or whether the save is lost.

## Facts (probed with engines 1.5.1, 2.0.0 and 3.0.0)

- Desktop v1.3.1 saves carry `5.9.0` in their header, saves of the deployed web player (engine 2.0.0) carry `5.9.6`,
  the same as engine 3.0.0. Both are rejected, so the header cannot tell an old save.
- The engine reports the same error (code 16) for old, newer, damaged and empty saves. It leaves the running game as it
  was, and the game can go on.
- A load started by the game (`opengame`) reports the error twice, with the same location and line: once during the load
  and once more after the player has answered the engine. Both are the same failure.

## What the player sees

When loading a save fails, the engine error dialog shows, instead of the engine's text and code:

> **This save can't be loaded**
> It was most likely made in an older version of the player. The save has not been deleted.

- Everywhere a save is loaded: slots, named saves, quickload, and loads started by the game (`opengame`); web and desktop.
- In all player languages: English, Russian, Ukrainian, Chinese.
- The save stays in storage and in the saves list.

## Not changed

- Other engine errors, including error 16 for a game file that fails to open, and errors with another code raised by the
  game's own code while a save loads (`$ongload`).
  Accepted limit: a corrupt game file opened while a save loads also reports error 16, and gets the save message.
- No converter, no mark on old saves in the list, no reading of the save's version.

## Approaches

1. **One message for every failed save load (picked).** Covers desktop and web saves. A damaged save gets it too, hence
   "most likely".
2. A message by the version in the save's header: more precise for desktop saves, misses all web saves.
3. Marking old saves in the list before loading: the same gap as 2, and more work.

## Tests

E2E on web and desktop, with a real save made by engine 1.5.1 (v1.3.1) as a fixture: the message appears, the save is
still there, the game goes on.
