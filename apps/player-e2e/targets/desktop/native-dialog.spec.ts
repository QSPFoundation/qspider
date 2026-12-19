import { describe, expect, it } from 'vitest';
import { driverDetails, driverFailure, driverStages, formatDialogTimeline } from './native-dialog';

describe('driverFailure', () => {
  it("keeps a driver's one-line failure as it is", () => {
    expect(driverFailure('dialog not found\r\n', 'win32')).toBe('dialog not found');
    expect(driverFailure('value not set (read back "C:\\x\\игра.qsps")\n', 'win32')).toBe(
      'value not set (read back "C:\\x\\игра.qsps")',
    );
    expect(driverFailure('The native file dialog did not appear within 10s\n', 'linux')).toBe(
      'The native file dialog did not appear within 10s',
    );
  });
  it('drops a leading UTF-8 BOM', () => {
    expect(driverFailure('\uFEFFdialog not found\r\n', 'win32')).toBe('dialog not found');
  });
  it('keeps the first line and the FullyQualifiedErrorId of a PowerShell error record on Windows', () => {
    const record = [
      'At C:\\a\\dialog.ps1:12 char:3',
      '+   $x = (',
      '+         ~',
      "Missing ')' in expression.",
      '    + CategoryInfo          : ParserError: (:) [], ParseException',
      '    + FullyQualifiedErrorId : MissingEndParenthesisInExpression',
      '',
    ].join('\r\n');
    expect(driverFailure(record, 'win32')).toBe('At C:\\a\\dialog.ps1:12 char:3 (MissingEndParenthesisInExpression)');
    expect(driverFailure('first\r\nsecond\r\n', 'win32')).toBe('first');
  });
  it('keeps the last line of a multi-line failure on Linux (a Python traceback ends with the error)', () => {
    expect(driverFailure('Traceback (most recent call last):\n  File "x"\nValueError: boom\n', 'linux')).toBe(
      'ValueError: boom',
    );
  });
  it("keeps the message apart from dialog.ps1's '|' detail lines", () => {
    const stderr = [
      'file name field not found',
      '| #32770 candidates: 1',
      "|   ControlType.ComboBox class='ComboBox' id='1148' name=''",
      '',
    ].join('\r\n');
    expect(driverFailure(stderr, 'win32')).toBe('file name field not found');
    expect(driverDetails(stderr)).toEqual([
      '| #32770 candidates: 1',
      "|   ControlType.ComboBox class='ComboBox' id='1148' name=''",
    ]);
    expect(driverDetails('dialog not found\r\n')).toEqual([]);
  });
  it('returns an empty string for empty stderr', () => {
    expect(driverFailure('', 'win32')).toBe('');
    expect(driverFailure('\n', 'linux')).toBe('');
  });
});

describe('driverStages', () => {
  it('reads STAGE lines and the ready line once they are complete, after a BOM, with CRLF or LF', () => {
    expect(driverStages('STAGE started\r\n')).toEqual(['started']);
    expect(driverStages('\uFEFFSTAGE started\r\nSTAGE uia\r\nREADY\r\n')).toEqual(['started', 'uia', 'ready']);
    expect(driverStages('STAGE dialog\nSTAGE location\n')).toEqual(['dialog', 'location']);
  });
  it('waits for the end of the line', () => {
    expect(driverStages('')).toEqual([]);
    expect(driverStages('STAGE sta')).toEqual([]);
    expect(driverStages('READY')).toEqual([]);
    expect(driverStages('STAGE started\r\nREA')).toEqual(['started']);
  });
  it('skips other lines and takes only the exact forms', () => {
    expect(driverStages('loading\r\nNOT READY\r\nREADYING\nready\nSTAGE\nSTAGE a b\nstage x\n')).toEqual([]);
    expect(driverStages('noise\nSTAGE dialog\nmore noise\n')).toEqual(['dialog']);
  });
});

describe('formatDialogTimeline', () => {
  it('lists each stage and the end, in seconds from the spawn', () => {
    expect(
      formatDialogTimeline(
        [
          { name: 'started', ms: 1204 },
          { name: 'uia', ms: 3410 },
          { name: 'ready', ms: 6020 },
        ],
        { name: 'done', ms: 7105 },
      ),
    ).toBe('Native file dialog timeline: started +1.20s | uia +3.41s | ready +6.02s | done +7.11s');
  });
  it('shows only the end when no stage was reached', () => {
    expect(formatDialogTimeline([], { name: 'killed', ms: 20003 })).toBe('Native file dialog timeline: killed +20.00s');
  });
});
