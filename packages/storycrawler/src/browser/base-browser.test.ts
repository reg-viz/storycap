import { BaseBrowser } from './base-browser';

const mockPuppeteer = {
  connect: jest.fn(),
  launch: jest.fn(),
};

jest.mock('puppeteer-core', () => mockPuppeteer);

class TestBrowser extends BaseBrowser {}

describe('existing Chromium browser', () => {
  const endpoint = 'wss://browser.example.com/devtools/browser/session?token=synthetic-token';
  const page = {};
  const context = { close: jest.fn(), newPage: jest.fn() };
  const browser = { createIncognitoBrowserContext: jest.fn(), close: jest.fn(), disconnect: jest.fn() };

  beforeEach(() => {
    jest.resetAllMocks();
    mockPuppeteer.connect.mockResolvedValue(browser);
    context.newPage.mockResolvedValue(page);
    browser.createIncognitoBrowserContext.mockResolvedValue(context);
  });

  test('closes its private context and detaches without stopping Chrome', async () => {
    const connection = await new TestBrowser({ browserWSEndpoint: endpoint }).boot();

    expect(mockPuppeteer.connect).toHaveBeenCalledWith({ browserWSEndpoint: endpoint });
    expect(mockPuppeteer.launch).not.toHaveBeenCalled();
    expect(connection.page).toBe(page);

    await connection.close();
    await connection.close();
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(browser.disconnect).toHaveBeenCalledTimes(1);
    expect(browser.close).not.toHaveBeenCalled();
  });

  test('releases a partially opened context and omits credentials from errors', async () => {
    context.newPage.mockRejectedValue(new Error(`Failed opening ${endpoint}`));

    await expect(new TestBrowser({ browserWSEndpoint: endpoint }).boot()).rejects.toEqual(
      new Error('Could not open a page in the remote Chromium browser. Check STORYCAP_BROWSER_WS_ENDPOINT.'),
    );
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(browser.disconnect).toHaveBeenCalledTimes(1);
    expect(browser.close).not.toHaveBeenCalled();
  });
});
