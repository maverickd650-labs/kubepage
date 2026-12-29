import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { getRequestListener } from "@hono/node-server";
import { type Browser, chromium, type Page as Tab } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/server/app";
import { Feed } from "../src/server/feed";
import type {
  Group,
  Page,
  PageMessage,
  Tile,
  WidgetsMessage,
} from "../src/shared/page";

const webRoot = "dist/web";
const browserPath = process.env.BROWSER_PATH ?? chromium.executablePath();
// `mise run test` makes both. CI fails without them instead of skipping these tests.
const ready =
  Boolean(process.env.CI) || (existsSync(webRoot) && existsSync(browserPath));

const long = "a name that is much too long for the space that a tile has";
const tile = (name: string, options: Partial<Tile> = {}): Tile => ({
  id: `default/${name}`,
  name,
  icon: "mdi-home",
  href: "https://app.example.com",
  ...options,
});
const group = (
  name: string,
  tiles: Tile[],
  options: Partial<Group> = {},
): Group => ({
  name,
  showName: true,
  style: "column",
  columns: 4,
  tiles,
  groups: [],
  links: [],
  ...options,
});

/** Something of everything that takes up space on the page. */
const fullPage: Page = {
  title: "Browser test",
  theme: "auto",
  color: "slate",
  headerStyle: "underlined",
  header: [
    { cluster: {} },
    { search: { suggestions: false } },
    { weather: { label: "Amsterdam" } },
    { datetime: {} },
  ],
  groups: [
    group(
      "Media",
      [
        tile("Plex", {
          description: `${long} too`,
          pods: "running",
          monitored: true,
          labels: ["Streams", "Films", "Series", "Albums"],
        }),
        tile("Jellyfin", { description: `${long} too`, pods: "partial" }),
        tile("Broken app", { icon: "plex.png", labels: ["Queue"] }),
      ],
      { style: "row", columns: 3, tab: "Apps" },
    ),
    group("Home", [tile("Mealie"), tile("Router")], { tab: "Apps" }),
    group("Storage", [tile(long), tile("Files")], {
      tab: "Apps",
      icon: "mdi-harddisk",
    }),
    group("Other", [tile("Grafana")], { tab: "Monitoring" }),
  ],
  bookmarks: [
    {
      group: "Reading",
      links: [
        { name: "News", href: "https://news.example.com" },
        {
          name: `${long} too`,
          href: "https://a-long-host-name.docs.example.com",
        },
      ],
    },
  ],
  fullWidth: false,
  equalHeights: false,
  quickLaunch: true,
};
const fullWidgets: WidgetsMessage = {
  tiles: {
    "default/Plex": { values: [3, 15_000, { bytes: 3e12 }, null] },
    "default/Broken app": { error: "Can't reach the app at its address" },
  },
  monitors: { "default/Plex": { values: { up: true, milliseconds: 12 } } },
  header: {
    0: {
      values: {
        usage: ["cluster", "node-1"].map((name) => ({
          name,
          used: { cpu: 2, memory: 8e9 },
          total: { cpu: 8, memory: 32e9 },
        })),
      },
    },
    2: { values: { weather: { temperature: 7, code: 3, day: true } } },
  },
};

describe.skipIf(!ready)("the built page in a browser", () => {
  let browser: Browser;
  let server: Server;
  let address: string;
  let shown: Page = fullPage;
  const page = new Feed(
    (): PageMessage => ({
      dashboard: { namespace: "default", name: "home" },
      page: shown,
    }),
  );
  const widgets = new Feed(() => fullWidgets);
  /** Puts another page on the server, which sends it to the open ones. */
  const serve = (next: Partial<Page>) => {
    shown = { ...fullPage, ...next };
    page.refresh();
  };

  beforeAll(async () => {
    page.refresh();
    widgets.refresh();
    const app = createApp(
      { page, widgets, suggest: async () => [], onWatched: () => {} },
      webRoot,
    );
    server = createServer(getRequestListener(app.fetch));
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    browser = await chromium.launch({ executablePath: browserPath });
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    server?.closeAllConnections();
    server?.close();
  });

  /** What went wrong in the tabs of the running test, such as a script that the security policy refused. */
  let problems: string[] = [];
  afterEach(async () => {
    for (const context of browser.contexts()) await context.close();
    serve({});
    const found = problems;
    problems = [];
    expect(found).toEqual([]);
  });

  const open = async (
    width = 1440,
    colorScheme: "light" | "dark" = "dark",
  ): Promise<Tab> => {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      colorScheme,
    });
    const tab = await context.newPage();
    tab.setDefaultTimeout(10_000);
    tab.on("pageerror", (error) => problems.push(error.message));
    tab.on("console", (message) => {
      if (["error", "warning"].includes(message.type()))
        problems.push(message.text());
    });
    // The icons are on the internet, which the test must not need.
    await context.route(
      (url) => url.origin !== new URL(address).origin,
      (route) =>
        route.fulfill({
          contentType: "image/svg+xml",
          headers: { "Access-Control-Allow-Origin": "*" },
          body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1H0z"/></svg>',
        }),
    );
    await tab.goto(address);
    // The numbers come last.
    await tab.getByText("15,000").waitFor();
    await tab.evaluate(() => document.fonts.ready.then(() => {}));
    return tab;
  };

  const boxOf = async (tab: Tab, name: string) => {
    const box = await tab
      .locator("li", { has: tab.getByText(name, { exact: true }) })
      .boundingBox();
    if (!box) throw new Error(`${name} is not visible`);
    return box;
  };

  // A small phone, a phone, a tablet, a laptop and a large screen.
  it.each([320, 390, 768, 1280, 2560])(
    "fits everything side by side or below each other at %i pixels",
    async (width) => {
      const tab = await open(width);
      const { wrong, tiles } = await tab.evaluate(() => {
        const wrong: string[] = [];
        const width = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth > width)
          wrong.push("the page scrolls sideways");
        const parts = [
          ...document.querySelectorAll("header > *, nav, h2, main li"),
        ]
          .filter((element) => element.checkVisibility())
          .map((element) => ({
            name: element.textContent?.trim().slice(0, 40),
            inList: element.matches("li"),
            box: element.getBoundingClientRect(),
          }));
        // A pixel of room, because sizes are rounded.
        for (const [index, { name, box }] of parts.entries()) {
          if (box.width < 20 || box.height < 10)
            wrong.push(`${name} has no room`);
          if (box.left < -1 || box.right > width + 1)
            wrong.push(`${name} is partly off the screen`);
          for (const other of parts.slice(index + 1))
            if (
              box.left < other.box.right - 1 &&
              other.box.left < box.right - 1 &&
              box.top < other.box.bottom - 1 &&
              other.box.top < box.bottom - 1
            )
              wrong.push(`${name} is on top of ${other.name}`);
        }
        const tiles = parts.filter(({ inList }) => inList).length;
        return { wrong, tiles };
      });
      expect(wrong).toEqual([]);
      // 7 on the first tab, and 2 bookmarks.
      expect(tiles).toBe(9);
    },
  );

  it("puts the tiles of a row next to each other and those of a column below each other", async () => {
    const tab = await open();
    const [first, second, third] = await Promise.all(
      ["Plex", "Jellyfin", "Broken app"].map((name) => boxOf(tab, name)),
    );
    expect(second?.y).toBe(first?.y);
    expect(third?.y).toBe(first?.y);
    expect(second?.x).toBeGreaterThan(first?.x ?? 0);
    expect(third?.x).toBeGreaterThan(second?.x ?? 0);

    const [above, below, beside] = await Promise.all(
      ["Mealie", "Router", long].map((name) => boxOf(tab, name)),
    );
    expect(below?.x).toBe(above?.x);
    expect(below?.y).toBeGreaterThan(above?.y ?? 0);
    expect(beside?.y).toBe(above?.y);
  });

  it("has its own font, and colours that follow the system", async () => {
    const look = async (colorScheme: "light" | "dark") => {
      const tab = await open(1440, colorScheme);
      return tab.evaluate(() => {
        const { backgroundColor, fontFamily } = getComputedStyle(
          document.documentElement,
        );
        // Its first channel, lightness, whatever way the browser writes the colour.
        const canvas = document.createElement("canvas").getContext("2d");
        if (!canvas) throw new Error("no canvas");
        canvas.fillStyle = backgroundColor;
        canvas.fillRect(0, 0, 1, 1);
        return {
          brightness: canvas.getImageData(0, 0, 1, 1).data[0] ?? 0,
          font: fontFamily.split(",")[0],
          loaded: [...document.fonts].some(
            ({ family, status }) =>
              family.includes("Manrope") && status === "loaded",
          ),
        };
      });
    };
    const light = await look("light");
    const dark = await look("dark");
    expect(light).toMatchObject({ font: '"Manrope Variable"', loaded: true });
    expect(light.brightness).toBeGreaterThan(200);
    expect(dark.brightness).toBeLessThan(80);
  });

  it("shows one tab at a time, and folds a group away", async () => {
    const tab = await open();
    const plex = tab.getByText("Plex", { exact: true });
    await tab.getByRole("button", { name: "Media" }).click();
    await plex.waitFor({ state: "hidden" });
    await tab.getByRole("button", { name: "Media" }).click();
    await plex.waitFor();
    await tab.getByRole("button", { name: "Monitoring" }).click();
    await tab.getByText("Grafana").waitFor();
    await plex.waitFor({ state: "hidden" });
  });

  it.each([390, 1440])(
    "opens quick launch on the screen at %i pixels",
    async (width) => {
      const tab = await open(width);
      // Its script arrives a moment after the page, and nothing shows when it listens.
      const dialog = tab.getByRole("dialog");
      await expect
        .poll(async () => {
          await tab.keyboard.press("Control+k");
          return dialog.isVisible();
        })
        .toBe(true);
      await tab.keyboard.type("graf");
      await dialog.getByRole("option", { name: "Grafana" }).waitFor();
      const box = await dialog.boundingBox();
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect(box?.y).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      await tab.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
    },
  );

  it("gives the focus back when quick launch closes", async () => {
    const tab = await open();
    const box = tab.getByRole("searchbox");
    const dialog = tab.getByRole("dialog");
    await expect
      .poll(async () => {
        await box.focus();
        await tab.keyboard.press("Control+k");
        return dialog.isVisible();
      })
      .toBe(true);
    // Beside the dialog.
    await tab.mouse.click(5, 500);
    await dialog.waitFor({ state: "detached" });
    expect(
      await box.evaluate((element) => element === document.activeElement),
    ).toBe(true);
  });

  it("follows a change without a reload", async () => {
    const tab = await open();
    serve({ groups: [group("New", [tile("Immich")])] });
    await tab.getByText("Immich").waitFor();
    await tab.getByText("Mealie").waitFor({ state: "detached" });
  });
});
