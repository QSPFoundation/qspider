import { describe, expect, it } from 'vitest';
import { clearReport, formatClearReport, keptEntry, webviewProfileDir } from './webview-data';

describe('clearReport', () => {
  it('reads the URL the app goes to when the clear is done, with its fields', () => {
    expect(clearReport('about:blank#cleared;blank=120;clear=340')).toEqual({
      outcome: 'cleared',
      fields: { blank: '120', clear: '340' },
    });
    expect(
      clearReport('about:blank#failed;stage=blank-timeout;blank=-;detail=http%3A%2F%2Ftauri.localhost%2Fa%20b%3Bc'),
    ).toEqual({
      outcome: 'failed',
      fields: { stage: 'blank-timeout', blank: '-', detail: 'http://tauri.localhost/a b;c' },
    });
  });

  it('reads an outcome without fields', () => {
    expect(clearReport('about:blank#cleared')).toEqual({ outcome: 'cleared', fields: {} });
    expect(clearReport('about:blank#failed')).toEqual({ outcome: 'failed', fields: {} });
  });

  it('keeps a value that does not decode', () => {
    expect(clearReport('about:blank#failed;stage=clear;detail=100%')).toEqual({
      outcome: 'failed',
      fields: { stage: 'clear', detail: '100%' },
    });
  });

  it('is pending on the app page, on the bare about:blank the clear runs on, and on a look-alike', () => {
    expect(clearReport('https://tauri.localhost/').outcome).toBe('pending');
    expect(clearReport('about:blank').outcome).toBe('pending');
    expect(clearReport('about:blank#clearedish').outcome).toBe('pending');
  });
});

describe('formatClearReport', () => {
  it('lists the steps of a clear that is done', () => {
    expect(formatClearReport(clearReport('about:blank#cleared;blank=120;clear=340'), 712)).toBe(
      'WebView2 data clear: cleared | blank 0.12s | clear 0.34s | total 0.71s',
    );
  });

  it('names the failed step and its detail', () => {
    expect(
      formatClearReport(clearReport('about:blank#failed;stage=blank-timeout;blank=-;detail=http%3A%2F%2Fx%2F'), 10700),
    ).toBe('WebView2 data clear: failed at blank-timeout (http://x/) | blank - | total 10.70s');
    expect(formatClearReport(clearReport('about:blank#failed;stage=clear-timeout;blank=80;detail='), 10400)).toBe(
      'WebView2 data clear: failed at clear-timeout | blank 0.08s | total 10.40s',
    );
  });

  it('says so when the outcome is missing or has no step', () => {
    expect(formatClearReport(clearReport('about:blank#failed'), 900)).toBe(
      'WebView2 data clear: failed at an unnamed step | blank - | total 0.90s',
    );
    expect(formatClearReport(clearReport('about:blank'), 25000)).toBe(
      'WebView2 data clear: not done | blank - | total 25.00s',
    );
  });
});

describe('webviewProfileDir', () => {
  it('is EBWebView inside the user data folder', () => {
    expect(webviewProfileDir('C:\\Users\\ci\\AppData\\Local\\org.qsp.qspider')).toBe(
      'C:\\Users\\ci\\AppData\\Local\\org.qsp.qspider\\EBWebView',
    );
  });
});

describe('keptEntry', () => {
  const local = 'C:\\Users\\ci\\AppData\\Local\\org.qsp.qspider';
  const profile = `${local}\\EBWebView`;

  it('keeps the profile folder of the dir that holds it', () => {
    expect(keptEntry(local, profile)).toBe('EBWebView');
  });

  it('matches the dir case-insensitively and with a trailing or forward separator', () => {
    expect(keptEntry('c:\\users\\ci\\appdata\\local\\ORG.QSP.QSPIDER\\', profile)).toBe('EBWebView');
    expect(keptEntry('C:/Users/ci/AppData/Local/org.qsp.qspider', profile)).toBe('EBWebView');
  });

  it('keeps nothing in the other app data dirs', () => {
    expect(keptEntry('C:\\Users\\ci\\AppData\\Roaming\\org.qsp.qspider', profile)).toBeNull();
    expect(keptEntry('C:\\Users\\ci\\AppData\\Local\\org.qsp.e2e.standalone', profile)).toBeNull();
  });

  it('keeps nothing deeper down or when nothing is to be kept', () => {
    expect(keptEntry('C:\\Users\\ci\\AppData\\Local', profile)).toBeNull();
    expect(keptEntry(local, undefined)).toBeNull();
  });
});
