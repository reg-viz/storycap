import type {
  Browser as PuppeteerBrowser,
  BrowserContext,
  Page,
  LaunchOptions,
  BrowserLaunchArgumentOptions,
} from 'puppeteer-core';
import { sleep } from '../async-utils';
import { findChrome } from '../find-chrome';
import { ChromiumNotFoundError } from '../errors';
import { ChromeChannel } from '../types';

function getPuppeteer() {
  const pc = require('puppeteer-core') as typeof import('puppeteer-core');
  return pc;
}

/**
 *
 * Parameter for {@link BaseBrowser}
 *
 **/
export interface BaseBrowserOptions {
  /**
   *
   * Options to launch Puppeteer Browser instance.
   *
   **/
  launchOptions?: LaunchOptions & BrowserLaunchArgumentOptions;

  /**
   *
   * Channel to search installed Chromium for.
   *
   **/
  chromiumChannel?: ChromeChannel;

  /**
   *
   * User defind Chromium execuatable binary path
   *
   **/
  chromiumPath?: string;

  /**
   * Complete browser-level CDP WebSocket URL. A remote browser uses a fresh context
   * for captures and keeps running after Storycap disconnects. Pass authenticated
   * URLs as secrets. For an example of obtaining one, see the
   * [Cloudbrowser connection guide](https://cloudbrowser.tv/docs/connections).
   */
  browserWSEndpoint?: string;
}

/**
 *
 * Wrapper for Puppeteer page.
 *
 **/
export abstract class BaseBrowser {
  private browser?: PuppeteerBrowser;
  private remoteContext?: BrowserContext;
  private _page!: Page;
  private _executablePath = '';
  private debugInputResolver = () => {};
  private debugInputPromise: Promise<void> = Promise.resolve();

  /**
   *
   * @param opt See {@link BaseBrowserOptions}
   *
   **/
  constructor(protected opt: BaseBrowserOptions) {}

  /**
   *
   * @returns Puppeteer Page object.
   *
   * @remarks
   * Use this after calling `boot`.
   *
   **/
  get page(): Page {
    return this._page;
  }

  /**
   *
   * Instantiates Puppeteer browser and page.
   *
   **/
  async boot() {
    if (this.opt.browserWSEndpoint) {
      try {
        this.browser = await getPuppeteer().connect({ browserWSEndpoint: this.opt.browserWSEndpoint });
        this.remoteContext = await this.browser.createIncognitoBrowserContext();
        this._page = await this.remoteContext.newPage();
      } catch {
        await this.close();
        throw new Error('Could not open a page in the remote Chromium browser. Check STORYCAP_BROWSER_WS_ENDPOINT.');
      }
      return this;
    }

    const baseExecutablePath = this.opt.chromiumPath || this.opt.launchOptions?.executablePath;
    const { executablePath } = await findChrome({
      executablePath: baseExecutablePath,
      channel: this.opt.chromiumChannel,
    });
    if (!executablePath) {
      throw new ChromiumNotFoundError();
    }
    this._executablePath = executablePath;
    const puppeteer = getPuppeteer();
    this.browser = await puppeteer.launch({
      ...(this.opt.launchOptions || {
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
        headless: true,
      }),
      executablePath,
    });
    this._page = await this.browser.newPage();
    await this.setupDebugInput();
    return this;
  }

  /**
   *
   * Disposes Puppeteer browser and pages.
   *
   **/
  async close() {
    if (this.opt.browserWSEndpoint) {
      const { browser, remoteContext } = this;
      this.browser = undefined;
      this.remoteContext = undefined;
      try {
        await remoteContext?.close();
      } catch {
        // The connection may already be closed.
      } finally {
        browser?.disconnect();
      }
      return;
    }

    try {
      await this._page.close();
      await sleep(50);
      await this.browser?.close();
    } catch (e) {
      // nothing to do
    }
  }

  /**
   *
   * Get found or user defined executable Chromium binray path.
   *
   **/
  get executablePath() {
    return this._executablePath;
  }

  /**
   *
   * Waits for developer's action only if the browser is instantiated with `headless: false` .
   *
   * @example
   *
   * ```ts
   * class MyBrowser extends BaseBrowser {
   *   async doSomething() {
   *     doXxxx();
   *
   *     // This method stops until developer inputs `nextStep()` into the page's developer console
   *     await this.waitForDebugInput();
   *     doYyyy();
   *   }
   * }
   * ```
   *
   **/
  protected async waitForDebugInput() {
    if (!this.opt.browserWSEndpoint && this.opt.launchOptions && this.opt.launchOptions.headless === false) {
      // eslint-disable-next-line no-console
      console.log(
        'story-crawler waits for your input. Open Puppeteer devtool console and exec "nextStep()" to go to the next step.',
      );
      await this.debugInputPromise;
    }
  }

  private async setupDebugInput() {
    if (this.opt.launchOptions && this.opt.launchOptions.headless === false) {
      const resetInput: () => void = () =>
        (this.debugInputPromise = new Promise<void>(res => (this.debugInputResolver = res)).then(() => {
          setTimeout(() => resetInput(), 10);
          return;
        }));
      resetInput();
      await this._page.exposeFunction('nextStep', () => this.debugInputResolver());
    }
  }
}
