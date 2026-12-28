import { readFileSync } from 'node:fs';
import type { Answerable, AnswersQuestions, PerformsActivities, UsesAbilities } from '@serenity-js/core';
import type { PageElement } from '@serenity-js/web';
import { ClickWhenPresent } from '../../screenplay/support/presence';
import { BrowseTheWebWithPlaywright, type PlaywrightPage } from '@serenity-js/playwright';
import type { Locator } from '@playwright/test';
import { TEST_PACK } from '../../fixtures/test-pack';
import { type ClickPoint, OperatePlayer } from '../../screenplay/support/operate-player';

/** The web player: a page at the app root; files open through the shelf's Open game file input. */
export class OperateWebPlayer extends OperatePlayer {
  private readonly proxied: string[] = [];

  async startPlayer(actor: UsesAbilities & AnswersQuestions): Promise<void> {
    const page = await BrowseTheWebWithPlaywright.as(actor).currentPage();
    await page.navigateTo('/');
  }

  async restartPlayer(actor: UsesAbilities & AnswersQuestions): Promise<void> {
    // A full page load in the same browser context (page.goto, not a client-side route change): the
    // app's init() runs again and reads the shelf and saves back from IndexedDB.
    const page = await BrowseTheWebWithPlaywright.as(actor).currentPage();
    await page.navigateTo('/');
  }

  async relaunchPlayerWith(_actor: UsesAbilities & AnswersQuestions, _args: string[]): Promise<void> {
    throw new Error('relaunchPlayerWith is not supported on web');
  }

  async loadTestPack(actor: UsesAbilities & AnswersQuestions): Promise<void> {
    // The pack zip is built by global-setup.ts.
    await this.openGameFile(actor, TEST_PACK.zipPath);
  }

  async dropGameFile(_actor: UsesAbilities & AnswersQuestions, _path: string): Promise<void> {
    throw new Error('dropGameFile is not supported on web');
  }

  async openGameUrl(actor: UsesAbilities & AnswersQuestions, url: string): Promise<void> {
    const page = await BrowseTheWebWithPlaywright.as(actor).currentPage();
    // A relative url is resolved against the origin the player is served at (the config's baseURL).
    await page.navigateTo('/');
    const origin = new URL((await page.url()).href).origin;
    await page.navigateTo(`/?game=${encodeURIComponent(new URL(url, origin).href)}`);
  }

  async clickAt(actor: AnswersQuestions, element: Answerable<PageElement>, at?: ClickPoint): Promise<void> {
    // Playwright's own click scrolls only when the element is out of view, and takes a position from the top-left.
    const locator = (await (await actor.answer(element)).nativeElement()) as Locator;
    await locator.click(at ? { position: at } : undefined);
  }

  async clickMapArea(
    actor: UsesAbilities & AnswersQuestions & PerformsActivities,
    _area: Answerable<PageElement>,
    image: Answerable<PageElement>,
  ): Promise<void> {
    await actor.attemptsTo(ClickWhenPresent(image));
  }

  async loadGame(actor: UsesAbilities & AnswersQuestions, path: string): Promise<void> {
    // The Open game input is already the cheapest route on web.
    await this.openGameFile(actor, path);
  }

  async openGameFile(actor: UsesAbilities & AnswersQuestions, path: string): Promise<void> {
    // Serenity's web API has no file upload, so this uses the native Playwright page.
    const page = (await BrowseTheWebWithPlaywright.as(actor).currentPage()) as PlaywrightPage;
    await (await page.nativePage()).locator('#openGame').setInputFiles(path);
  }

  async replaceStoredSaves(actor: UsesAbilities & AnswersQuestions, path: string): Promise<void> {
    const page = (await BrowseTheWebWithPlaywright.as(actor).currentPage()) as PlaywrightPage;
    // The player's own store (libs/browser db.ts), written past the player: it has no way to import a save.
    const replaced = await (
      await page.nativePage()
    ).evaluate(
      (bytes) =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open('QspiderDatabase');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const transaction = db.transaction('gameSaves', 'readwrite');
            let count = 0;
            const cursors = transaction.objectStore('gameSaves').openCursor();
            cursors.onsuccess = () => {
              const cursor = cursors.result;
              if (!cursor) return;
              count++;
              cursor.update({ ...cursor.value, data: new Uint8Array(bytes).buffer });
              cursor.continue();
            };
            transaction.oncomplete = () => {
              db.close();
              resolve(count);
            };
            transaction.onabort = () => reject(transaction.error);
          };
        }),
      [...readFileSync(path)],
    );
    if (!replaced) throw new Error('No stored save to replace');
  }

  async delayRequests(actor: UsesAbilities & AnswersQuestions, pathSuffix: string, ms: number): Promise<void> {
    await this.holdBack(actor, (url) => url.pathname.endsWith(pathSuffix), ms);
  }

  async delayGameLinkPage(actor: UsesAbilities & AnswersQuestions, ms: number): Promise<void> {
    // The game link's own document (openGameUrl's second navigation), not the app's assets or the worker script.
    await this.holdBack(actor, (url) => url.pathname === '/' && url.searchParams.has('game'), ms);
  }

  private async holdBack(actor: UsesAbilities & AnswersQuestions, matches: (url: URL) => boolean, ms: number) {
    const page = (await BrowseTheWebWithPlaywright.as(actor).currentPage()) as PlaywrightPage;
    // The server answers late: the route holds the request for `ms` before it goes on to the network. It is
    // routed on the browser context, not the page: a page route never sees the service worker's own requests
    // (its script, and what it fetches from the network).
    await (await page.nativePage()).context().route(matches, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      await route.continue().catch(() => undefined); // the page may have gone by then
    });
  }

  async routeThroughProxy(actor: UsesAbilities & AnswersQuestions, origin: string): Promise<void> {
    const page = (await BrowseTheWebWithPlaywright.as(actor).currentPage()) as PlaywrightPage;
    const native = await page.nativePage();
    const playerOrigin = new URL((await page.url()).href).origin;
    await native.route(
      (url) => url.origin === origin,
      (route) => route.abort('failed'),
    );
    await native.route('https://proxy.qspider.xyz/**', async (route) => {
      // The tail is btoa(encodeURI(original url)), see libs/utils/src/fetch.ts.
      const original = decodeURI(atob(new URL(route.request().url()).pathname.slice(1)));
      this.proxied.push(original);
      const target = new URL(original);
      // The fake origin's files are the player's own served fixtures, at the same path.
      const served =
        target.origin === origin ? await native.request.get(new URL(target.pathname, playerOrigin).href) : undefined;
      await route.fulfill({
        status: served?.status() ?? 404,
        headers: { 'access-control-allow-origin': '*' },
        body: served ? await served.body() : '',
      });
    });
  }

  async blockOrigin(actor: UsesAbilities & AnswersQuestions, origin: string): Promise<void> {
    const page = (await BrowseTheWebWithPlaywright.as(actor).currentPage()) as PlaywrightPage;
    // On the browser context, so it holds for every page and worker of the scenario, and from the first navigation.
    await (await page.nativePage()).context().route(
      (url) => url.origin === origin,
      (route) => route.abort('failed'),
    );
  }

  async proxiedUrls(): Promise<string[]> {
    return [...this.proxied];
  }

  async emulateColorScheme(actor: UsesAbilities & AnswersQuestions, scheme: 'light' | 'dark'): Promise<void> {
    const page = (await BrowseTheWebWithPlaywright.as(actor).currentPage()) as PlaywrightPage;
    await (await page.nativePage()).emulateMedia({ colorScheme: scheme });
  }

  async appRunning(_actor: UsesAbilities & AnswersQuestions): Promise<boolean> {
    throw new Error('appRunning is not supported on web');
  }

  async expectAppExit(_actor: UsesAbilities & AnswersQuestions): Promise<void> {
    throw new Error('expectAppExit is not supported on web');
  }
}
