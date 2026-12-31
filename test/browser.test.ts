import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { getRequestListener } from "@hono/node-server";
import {
  type Browser,
  chromium,
  type Locator,
  type Page as Tab,
} from "playwright-core";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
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
const it = test.skipIf(!ready);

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

const listen = (port = 0) =>
  new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));

beforeAll(async () => {
  page.refresh();
  widgets.refresh();
  const app = createApp(
    { page, widgets, suggest: async () => [], onWatched: () => {} },
    webRoot,
  );
  server = createServer(getRequestListener(app.fetch));
  await listen();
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

const visibleBox = async (part: Locator) => {
  const box = await part.boundingBox();
  if (!box) throw new Error(`${part} is not visible`);
  return box;
};
const tileBox = (tab: Tab, name: string) =>
  visibleBox(tab.locator("li", { has: tab.getByText(name, { exact: true }) }));

interface Part {
  name: string;
  inList: boolean;
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/** Everything on the page that must not cover anything else. */
const partsOf = (tab: Tab): Promise<Part[]> =>
  tab.evaluate(() =>
    [...document.querySelectorAll("header > *, nav, h2, main li")]
      .filter((element) => element.checkVisibility())
      .map((element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        const name = element.textContent.trim().slice(0, 40);
        return {
          name,
          inList: element.matches("li"),
          left,
          right,
          top,
          bottom,
        };
      }),
  );

const hasNoRoom = (part: Part) =>
  part.right - part.left < 20 || part.bottom - part.top < 10;
// This and `overlap` leave a pixel of room, because sizes are rounded.
const isOffScreen = (part: Part, width: number) =>
  part.left < -1 || part.right > width + 1;
const overlap = (one: Part, other: Part) =>
  one.left < other.right - 1 &&
  other.left < one.right - 1 &&
  one.top < other.bottom - 1 &&
  other.top < one.bottom - 1;

/** What is wrong with where the parts are, on a page of this width. */
const layoutProblems = (parts: Part[], width: number) =>
  parts.flatMap((part, index) => [
    ...(hasNoRoom(part) ? [`${part.name} has no room`] : []),
    ...(isOffScreen(part, width)
      ? [`${part.name} is partly off the screen`]
      : []),
    ...parts
      .slice(index + 1)
      .filter((other) => overlap(part, other))
      .map((other) => `${part.name} is on top of ${other.name}`),
  ]);

// A small phone, a phone, a tablet, a laptop and a large screen.
it.each([320, 390, 768, 1280, 2560])(
  "fits everything side by side or below each other at %i pixels",
  async (width) => {
    const tab = await open(width);
    const root = await tab.evaluate(() => {
      const { clientWidth, scrollWidth } = document.documentElement;
      return { clientWidth, scrollWidth };
    });
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
    const parts = await partsOf(tab);
    expect(layoutProblems(parts, root.clientWidth)).toEqual([]);
    // 7 on the first tab, and 2 bookmarks.
    expect(parts.filter(({ inList }) => inList)).toHaveLength(9);
  },
);

it("puts the tiles of a row next to each other", async () => {
  const tab = await open();
  const first = await tileBox(tab, "Plex");
  const second = await tileBox(tab, "Jellyfin");
  const third = await tileBox(tab, "Broken app");
  expect([second.y, third.y]).toEqual([first.y, first.y]);
  expect(second.x).toBeGreaterThan(first.x);
  expect(third.x).toBeGreaterThan(second.x);
});

it("puts two header widgets next to each other on a phone, but all nodes in a row of their own", async () => {
  const header = [
    { cluster: {} },
    { weather: { label: "Amsterdam" } },
    { weather: { label: "Oslo" } },
    { search: { suggestions: false } },
    { datetime: {} },
  ];
  serve({ header });
  const tab = await open(390);
  const boxes = async () => {
    const parts = await tab.locator("header > *").all();
    return Promise.all(parts.map(visibleBox));
  };
  const [cluster, , town, search, clock] = await boxes();
  if (!cluster || !town || !search || !clock) throw new Error("no header");
  const middle = ({ y, height }: typeof clock) => y + height / 2;
  expect(clock.x).toBeGreaterThan(town.x);
  expect(Math.abs(middle(clock) - middle(town))).toBeLessThan(2);
  expect(search.y).toBeGreaterThan(clock.y);
  expect(cluster.width).toBeLessThan(search.width / 2);

  serve({ header: [{ cluster: { nodes: true } }, ...header.slice(1)] });
  await expect.poll(async () => (await boxes())[0]?.width).toBe(search.width);
});

it("has cards that hide most of a background picture", async () => {
  const tab = await open();
  const card = tab.getByRole("link", { name: "Plex" });
  /** From 0, clear, to 255, solid. */
  const solidity = () =>
    card.evaluate((element) => {
      const canvas = document.createElement("canvas").getContext("2d");
      if (!canvas) throw new Error("no canvas");
      canvas.fillStyle = getComputedStyle(element).backgroundColor;
      canvas.fillRect(0, 0, 1, 1);
      return canvas.getImageData(0, 0, 1, 1).data[3];
    });
  expect(await solidity()).toBeLessThan(50);
  serve({
    background: { image: "https://pictures.example.com/a.svg", opacity: 40 },
  });
  await expect.poll(solidity).toBeGreaterThan(190);
  await card.hover();
  await expect.poll(solidity).toBeGreaterThan(190);
});

it("puts the tiles of a column below each other, and columns side by side", async () => {
  const tab = await open();
  const above = await tileBox(tab, "Mealie");
  const below = await tileBox(tab, "Router");
  const beside = await tileBox(tab, long);
  expect(below.x).toBe(above.x);
  expect(below.y).toBeGreaterThan(above.y);
  expect(beside.y).toBe(above.y);
});

/** The page's background colour as red, green and blue, whatever way the browser writes it. */
const backgroundOf = (tab: Tab): Promise<number[]> =>
  tab.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d");
    if (!canvas) throw new Error("no canvas");
    const root = getComputedStyle(document.documentElement);
    canvas.fillStyle = root.backgroundColor;
    canvas.fillRect(0, 0, 1, 1);
    return [...canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  });

it("has its own font, and colours that follow the system", async () => {
  const tab = await open(1440, "light");
  const font = await tab.evaluate(() => ({
    name: getComputedStyle(document.documentElement).fontFamily.split(",")[0],
    loaded: [...document.fonts].some(
      ({ family, status }) => family.includes("Manrope") && status === "loaded",
    ),
  }));
  expect(font).toEqual({ name: '"Manrope Variable"', loaded: true });
  expect(Math.min(...(await backgroundOf(tab)))).toBeGreaterThan(200);
  await tab.emulateMedia({ colorScheme: "dark" });
  await expect
    .poll(async () => Math.max(...(await backgroundOf(tab))))
    .toBeLessThan(80);
});

it.each([
  ["dark", "light", true],
  ["light", "dark", false],
  ["auto", "dark", true],
  ["auto", "light", false],
] as const)(
  "starts out in the %s theme on a %s device, before any script or data",
  async (theme, colorScheme, dark) => {
    serve({ theme, color: "red" });
    const context = await browser.newContext({
      colorScheme,
      javaScriptEnabled: false,
    });
    const tab = await context.newPage();
    await tab.goto(address);
    const [red = 0, green = 0] = await backgroundOf(tab);
    expect(green < 130).toBe(dark);
    // Not the usual slate, which is more green than red.
    expect(red).toBeGreaterThan(green);
  },
);

const openQuickLaunch = async (tab: Tab): Promise<Locator> => {
  // Its script arrives a moment after the page, and nothing shows when it listens.
  const dialog = tab.getByRole("dialog");
  await expect
    .poll(async () => {
      await tab.keyboard.press("Control+k");
      return dialog.isVisible();
    })
    .toBe(true);
  return dialog;
};

it("opens a tab and a quick launch result in a new browser tab", async () => {
  const app = `${address}favicon.svg`;
  serve({
    groups: [
      fullPage.groups[0] as Group,
      group("Other", [tile("Grafana", { href: app })], { tab: "Monitoring" }),
    ],
  });
  const tab = await open();
  const opened = async (act: () => Promise<void>) => {
    const [other] = await Promise.all([
      tab.context().waitForEvent("page"),
      act(),
    ]);
    await other.waitForURL(/^http/);
    return other.url();
  };
  const click = { modifiers: ["ControlOrMeta" as const] };
  expect(
    await opened(() =>
      tab.getByRole("link", { name: "Monitoring" }).click(click),
    ),
  ).toBe(`${address}#Monitoring`);
  await tab.getByText("Plex", { exact: true }).waitFor();

  const result = tab.getByRole("option", { name: "Grafana" });
  await openQuickLaunch(tab);
  await tab.keyboard.type("graf");
  expect(await opened(() => tab.keyboard.press("Control+Enter"))).toBe(app);
  expect(await opened(() => result.click(click))).toBe(app);
  expect(tab.url()).toBe(address);
});

it("shows one tab at a time, and folds a group away", async () => {
  const tab = await open();
  const plex = tab.getByText("Plex", { exact: true });
  await tab.getByRole("button", { name: "Media" }).click();
  await plex.waitFor({ state: "hidden" });
  await tab.getByRole("button", { name: "Media" }).click();
  await plex.waitFor();
  await tab.getByRole("link", { name: "Monitoring" }).click();
  await tab.getByText("Grafana").waitFor();
  await plex.waitFor({ state: "hidden" });
});

it.each([390, 1440])(
  "opens quick launch on the screen at %i pixels",
  async (width) => {
    const tab = await open(width);
    const dialog = await openQuickLaunch(tab);
    await tab.keyboard.type("graf");
    await dialog.getByRole("option", { name: "Grafana" }).waitFor();
    const box = await visibleBox(dialog);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await tab.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  },
);

it("follows a change without a reload", async () => {
  const tab = await open();
  serve({ groups: [group("New", [tile("Immich")])] });
  await tab.getByText("Immich").waitFor();
  await tab.getByText("Mealie").waitFor({ state: "detached" });
});

it("says so while the server is gone, beside the quick launch button of a phone", async () => {
  const tab = await open(320);
  const notice = tab.getByText("Connection lost");
  const { port } = server.address() as AddressInfo;
  server.close();
  server.closeAllConnections();
  // Later than the ten seconds that it waits.
  await notice.waitFor({ timeout: 20_000 });
  const box = await visibleBox(notice);
  expect(box.x).toBeGreaterThanOrEqual(0);
  // The button takes up the last 68 pixels.
  expect(box.x + box.width).toBeLessThanOrEqual(320 - 68);
  await tab.getByText("Plex", { exact: true }).waitFor();

  await listen(port);
  await notice.waitFor({ state: "detached" });
  // Those of the connections that failed.
  problems = problems.filter((text) => !text.includes("net::ERR_"));
}, 40_000);
