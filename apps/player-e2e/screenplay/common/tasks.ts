import { Task } from '@serenity-js/core';
import { ClickWhenPresent, waitUntilAbsent } from '../support/presence';
import { ErrorDialogCloseButton } from './elements';

/** Closes the engine error dialog. */
export const CloseErrorDialog = (): Task =>
  Task.where(
    '#actor closes the error dialog',
    ClickWhenPresent(ErrorDialogCloseButton),
    waitUntilAbsent(ErrorDialogCloseButton),
  );
