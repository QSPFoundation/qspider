import { Interaction } from '@serenity-js/core';
import { OperatePlayer } from './operate-player';

/** Every save the player has stored now holds the bytes of the save file at `path`. */
export const ReplaceStoredSaves = (path: string): Interaction =>
  Interaction.where(`#actor has the stored saves replaced with ${path}`, (actor) =>
    OperatePlayer.as(actor).replaceStoredSaves(actor, path),
  );
