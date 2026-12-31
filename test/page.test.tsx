// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  Group,
  HeaderValues,
  HeaderWidget,
  Page,
  PageMessage,
  Tile,
  WidgetsMessage,
} from "../src/shared/page";
import { App } from "../src/web/app";
import { Failure } from "../src/web/components/failure";

/** Stands in for the server's event stream, which jsdom has no client for. */
class Events extends EventTarget {
  static readonly CLOSED = 2;
  static opened: Events[] = [];
  static get current(): Events {
    const last = Events.opened.at(-1);
    if (!last) throw new Error("the page has not connected");
    return last;
  }
  readyState = 1;
  onerror = () => {};
  constructor(readonly url: string) {
    super();
    Events.opened.push(this);
  }
  close() {
    this.readyState = Events.CLOSED;
  }
}

/** The system's light or dark setting. */
const system = Object.assign(new EventTarget(), { matches: false });

beforeEach(() => {
  Events.opened = [];
  system.matches = false;
  window.location.hash = "";
  vi.stubGlobal("EventSource", Events);
  vi.stubGlobal("matchMedia", () => system);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const send = (
  event: "page" | "widgets",
  message: PageMessage | WidgetsMessage,
) =>
  act(
    () =>
      void Events.current.dispatchEvent(
        new MessageEvent(event, { data: JSON.stringify(message) }),
      ),
  );
/** Lets time pass. Needs fake timers. */
const pass = (milliseconds: number) =>
  act(() => void vi.advanceTimersByTime(milliseconds));
const sendPage = (page: Partial<Page>) =>
  send("page", {
    dashboard: { namespace: "default", name: "home" },
    page: {
      title: "Home",
      theme: "auto",
      color: "slate",
      headerStyle: "underlined",
      header: [],
      groups: [],
      bookmarks: [],
      fullWidth: false,
      equalHeights: false,
      quickLaunch: false,
      ...page,
    },
  });
const sendWidgets = (widgets: Partial<WidgetsMessage>) =>
  send("widgets", { tiles: {}, header: {}, monitors: {}, ...widgets });
const show = (page: Partial<Page>) => {
  render(<App />);
  sendPage(page);
};

const tile = (name: string, options: Partial<Tile> = {}): Tile => ({
  id: `default/${name}`,
  name,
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
const card = (name: string) =>
  within(screen.getByText(name).closest("li") as HTMLElement);

it("reloads when the server is upgraded, but not when it only reconnects", () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { reload, hash: "" });
  show({});
  const version = (data: string) =>
    act(
      () =>
        void Events.current.dispatchEvent(
          new MessageEvent("version", { data }),
        ),
    );
  version("one");
  version("one");
  expect(reload).not.toHaveBeenCalled();
  version("two");
  expect(reload).toHaveBeenCalledOnce();
});

describe("the page", () => {
  it("is empty until the server answers, and then follows it", () => {
    const { container } = render(<App />);
    expect(container.innerHTML).toBe("");
    expect(Events.current.url).toBe("/api/events");

    sendPage({ title: "My lab", groups: [group("Media", [tile("Plex")])] });
    expect(document.title).toBe("My lab");
    screen.getByText("Plex");

    sendPage({ title: "My lab", groups: [group("Media", [tile("Jellyfin")])] });
    expect(screen.queryByText("Plex")).toBeNull();
    screen.getByText("Jellyfin");
  });

  it("says which Dashboard to create when there is none", () => {
    render(<App />);
    send("page", { dashboard: { namespace: "web", name: "main" }, page: null });
    expect(screen.getByRole("main").textContent).toContain(
      "Create a Dashboard named main in the web namespace",
    );
  });

  it("connects again after an error the browser gives up on, and only then", () => {
    vi.useFakeTimers();
    const { unmount } = render(<App />);
    Events.current.onerror();
    act(() => void vi.advanceTimersByTime(40_000));
    expect(Events.opened).toHaveLength(1);

    Events.current.readyState = Events.CLOSED;
    Events.current.onerror();
    vi.advanceTimersByTime(5_000);
    expect(Events.opened).toHaveLength(2);

    unmount();
    expect(Events.current.readyState).toBe(Events.CLOSED);
  });

  it("is not connected while its tab is hidden, and keeps what it showed", () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get");
    const become = (state: DocumentVisibilityState) => {
      visibility.mockReturnValue(state);
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
    };
    show({ groups: [group("Media", [tile("Plex")])] });

    // Also when it was about to try again.
    Events.current.readyState = Events.CLOSED;
    Events.current.onerror();
    become("hidden");
    vi.advanceTimersByTime(60_000);
    expect(Events.opened).toHaveLength(1);
    screen.getByText("Plex");

    become("visible");
    expect(Events.opened).toHaveLength(2);
    expect(Events.current.readyState).toBe(1);
    become("hidden");
    expect(Events.current.readyState).toBe(Events.CLOSED);
  });

  it("keeps the numbers after connecting again until there are new ones", () => {
    show({
      groups: [
        group("Media", [
          tile("Plex", { labels: ["Films"] }),
          tile("Stash", { labels: ["Scenes"] }),
        ]),
      ],
    });
    const films = { "default/Plex": { values: [412] } };
    sendWidgets({
      tiles: { ...films, "default/Stash": { values: [977] } },
    });

    // The server has nothing yet, then only the first.
    act(() => void Events.current.dispatchEvent(new Event("open")));
    sendWidgets({});
    screen.getByText("412");
    sendWidgets({ tiles: { "default/Plex": { values: [413] } } });
    screen.getByText("413");
    screen.getByText("977");

    // Its widget changed, so the number is no longer right.
    sendWidgets({});
    expect(screen.queryByText("413")).toBeNull();
    screen.getByText("977");
  });

  it("says that it waits for the server when that has no page yet", () => {
    vi.useFakeTimers();
    const { container } = render(<App />);
    pass(1_900);
    expect(container.innerHTML).toBe("");
    pass(200);
    screen.getByRole("heading", { name: "Waiting for the server" });
    sendPage({ groups: [group("Media", [tile("Plex")])] });
    screen.getByText("Plex");
    expect(screen.queryByText("Waiting for the server")).toBeNull();
  });

  it("says since when it is out of date, until the server sends it again", () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 2, 14, 32) });
    show({ groups: [group("Media", [tile("Plex")])] });
    const status = () => screen.getByRole("status").textContent;
    Events.current.onerror();
    pass(9_000);
    expect(status()).toBe("");
    pass(24 * 60 * 60_000);
    screen.getByText("Plex");
    expect(status()).toMatch(/^Connection lost\. Last updated .*2026.*32/);

    // A server that has not read the resources yet is no better.
    act(() => void Events.current.dispatchEvent(new Event("open")));
    expect(status()).not.toBe("");
    sendPage({});
    expect(status()).toBe("");
  });

  it("shows only the time when it went out of date today, and nothing for a short break", () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 2, 14, 32) });
    show({});
    const status = () => screen.getByRole("status").textContent;
    Events.current.onerror();
    pass(9_000);
    sendPage({});
    pass(9_000);
    expect(status()).toBe("");
    Events.current.onerror();
    pass(11_000);
    expect(status()).toMatch(/32/);
    expect(status()).not.toMatch(/2026/);
  });

  it("replaces a connection that has gone silent, but not a quiet one", () => {
    vi.useFakeTimers();
    show({});
    const [first] = Events.opened;
    for (let beat = 0; beat < 5; beat++) {
      pass(20_000);
      act(
        () =>
          void Events.current.dispatchEvent(
            new MessageEvent("alive", { data: "" }),
          ),
      );
    }
    expect(Events.opened).toHaveLength(1);
    pass(46_000);
    expect(Events.opened).toHaveLength(2);
    expect(first?.readyState).toBe(Events.CLOSED);
    expect(screen.getByRole("status").textContent).toBe("");
    pass(10_000);
    expect(screen.getByRole("status").textContent).not.toBe("");
  });

  it("follows the theme, or the system when that is auto", () => {
    const dark = () => document.documentElement.classList.contains("dark");
    const setSystem = (matches: boolean) => {
      system.matches = matches;
      act(() => void system.dispatchEvent(new Event("change")));
    };
    show({ color: "emerald" });
    expect(document.documentElement.style.getPropertyValue("--page-500")).toBe(
      "var(--color-emerald-500)",
    );
    expect(dark()).toBe(false);
    setSystem(true);
    expect(dark()).toBe(true);
    sendPage({ theme: "light" });
    expect(dark()).toBe(false);
    sendPage({ theme: "dark" });
    setSystem(false);
    expect(dark()).toBe(true);
  });

  it("is as wide as a container, or as the window", () => {
    show({});
    const main = screen.getByRole("main");
    expect(main.classList.contains("container")).toBe(true);
    sendPage({ fullWidth: true });
    expect(main.classList.contains("container")).toBe(false);
  });

  it("can have a background, whose address can't add other styles", () => {
    show({
      background: {
        image: 'https://a.example.com/x"); color: red',
        opacity: 40,
      },
    });
    const background = document.querySelector<HTMLElement>(
      "main > [aria-hidden]",
    );
    expect(background?.style.opacity).toBe("0.4");
    expect(background?.style.color).toBe("");
  });
});

describe("tiles", () => {
  it("link to the app only when there is an address", () => {
    show({
      groups: [
        group("Media", [
          tile("Plex", {
            href: "https://plex.example.com/",
            description: "Films",
          }),
          tile("NAS"),
        ]),
      ],
    });
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("https://plex.example.com/");
    expect(link.textContent).toBe("PlexFilms");
  });

  it("show numbers in the order of their labels, with a dash until they arrive", () => {
    show({
      groups: [
        group("Media", [tile("Plex", { labels: ["Streams", "Movies"] })]),
      ],
    });
    const numbers = () =>
      screen.getAllByRole("definition").map(({ textContent }) => textContent);
    expect(numbers()).toEqual(["-", "-"]);
    sendWidgets({ tiles: { "default/Plex": { values: [2, null] } } });
    expect(numbers()).toEqual(["2", "-"]);
    sendWidgets({ tiles: { "default/Plex": { error: "Can't connect" } } });
    screen.getByText("Can't connect");
    expect(screen.queryAllByRole("definition")).toEqual([]);
  });

  const statusOf = (name: string) =>
    card(name)
      .queryAllByText(/^(Up|Pods running|Site:|Pods:)/)
      .map((words) => words.parentElement?.textContent);

  it("have a dot while all is well, once all of it is known", () => {
    show({
      groups: [
        group("Media", [
          tile("Both", { pods: "running", monitored: true }),
          tile("Site", { monitored: true }),
          tile("Pods", { pods: "running" }),
          tile("Neither"),
        ]),
      ],
    });
    expect(["Both", "Site", "Pods", "Neither"].map(statusOf)).toEqual([
      [],
      [],
      ["Pods running"],
      [],
    ]);
    sendWidgets({
      monitors: {
        "default/Both": { values: { up: true, milliseconds: 12 } },
        "default/Site": { values: { up: true } },
      },
    });
    expect(["Both", "Site"].map(statusOf)).toEqual([
      ["Up, 12 ms. Pods running"],
      ["Up"],
    ]);
    screen.getByTitle("Up, 12 ms. Pods running");
  });

  it("say only what is wrong", () => {
    show({
      groups: [
        group("Media", [
          tile("Offline", { pods: "running", monitored: true }),
          tile("Partial", { pods: "partial", monitored: true }),
          tile("Both", { pods: "down", monitored: true }),
          tile("Certificate", { monitored: true }),
        ]),
      ],
    });
    // The pods don't wait for the site.
    expect(statusOf("Partial")).toEqual(["Pods: partial"]);
    sendWidgets({
      monitors: {
        "default/Offline": { values: { up: false } },
        "default/Partial": { values: { up: true, milliseconds: 12 } },
        "default/Both": { values: { up: false } },
        "default/Certificate": { values: { up: false, untrusted: true } },
      },
    });
    expect(["Offline", "Partial", "Both", "Certificate"].map(statusOf)).toEqual(
      [
        ["Site: Down"],
        ["Pods: partial"],
        ["Site: Down", "Pods: down"],
        ["Site: Bad certificate"],
      ],
    );
    screen.getByTitle("The TLS certificate is not trusted");
  });

  it("leave a gap for an icon that does not load, until the icon changes", () => {
    const show = (icon: string) =>
      sendPage({ groups: [group("Media", [tile("Plex", { icon })])] });
    render(<App />);
    show("plx");
    const image = () => document.querySelector("img");
    act(() => void image()?.dispatchEvent(new Event("error")));
    expect(image()).toBeNull();
    show("plex");
    expect(image()?.src).toContain("/plex.png");
  });
});

describe("groups", () => {
  it("fold away", async () => {
    show({
      groups: [
        group("Media", [tile("Plex", { href: "https://plex.example.com" })], {
          icon: "mdi-play",
        }),
      ],
    });
    const heading = screen.getByRole("button", { name: "Media" });
    await userEvent.click(heading);
    expect(screen.queryByRole("link")).toBeNull();
    await userEvent.click(heading);
    screen.getByRole("link");
  });

  it("nest, with heading levels that follow", () => {
    const inner = (name: string) => group(name, [tile(`in ${name}`)]);
    show({
      groups: [
        group("Named", [], { groups: [inner("One")], style: "row" }),
        group("Unnamed", [], { groups: [inner("Two")], showName: false }),
      ],
    });
    const headings = screen
      .getAllByRole("heading")
      .map(({ tagName, textContent }) => [tagName, textContent]);
    expect(headings).toEqual([
      ["H1", "Home"],
      ["H2", "Named"],
      ["H3", "One"],
      ["H2", "Two"],
    ]);
    within(screen.getByRole("region", { name: "Unnamed" })).getByText("in Two");
  });
});

describe("tabs", () => {
  const groups = [
    group("Everywhere", [tile("Always")]),
    group("Media", [tile("Plex")], { tab: "Fun & games" }),
    group("Tools", [tile("Grafana")], { tab: "Work" }),
  ];
  // By role, which leaves out what is hidden.
  const shown = () =>
    screen.getAllByRole("listitem").map(({ textContent }) => textContent);

  it("show their own groups and those without a tab", async () => {
    show({ groups });
    expect(shown()).toEqual(["Always", "Plex"]);
    await userEvent.click(screen.getByRole("link", { name: "Work" }));
    await waitFor(() => expect(shown()).toEqual(["Always", "Grafana"]));
    expect(
      screen.getByRole("link", { name: "Work" }).getAttribute("aria-current"),
    ).toBe("page");
    expect(window.location.hash).toBe("#Work");
  });

  it("keep a group folded while another tab shows", async () => {
    show({ groups });
    const heading = () => screen.getByRole("button", { name: "Media" });
    await userEvent.click(heading());
    await userEvent.click(screen.getByRole("link", { name: "Work" }));
    await waitFor(() => expect(shown()).toEqual(["Always", "Grafana"]));
    await userEvent.click(screen.getByRole("link", { name: "Fun & games" }));
    await waitFor(() =>
      expect(heading().getAttribute("aria-expanded")).toBe("false"),
    );
    expect(shown()).toEqual(["Always"]);
  });

  it.each([
    ["#Work", "Grafana"],
    ["#work", "Grafana"],
    ["#Fun%20%26%20games", "Plex"],
    ["#gone", "Plex"],
    ["#%", "Plex"],
  ])("open from the address %s", (hash, name) => {
    window.location.hash = hash;
    show({ groups });
    expect(shown()).toEqual(["Always", name]);
  });
});

it("bookmarks show an abbreviation, an icon or the first two letters, and the host", () => {
  show({
    bookmarks: [
      {
        group: "Dev",
        links: [
          { name: "GitHub", href: "https://github.com/x" },
          {
            name: "Docs",
            href: "https://docs.example.com",
            abbreviation: "K8",
          },
          { name: "Chat", href: "https://chat.example.com", icon: "slack" },
          {
            name: "Wiki",
            href: "https://wiki.example.com",
            icon: "wiki",
            abbreviation: "WI",
          },
        ],
      },
    ],
  });
  expect(
    screen.getAllByRole("link").map(({ textContent }) => textContent),
  ).toEqual([
    "GIGitHubgithub.com",
    "K8Docsdocs.example.com",
    "Chatchat.example.com",
    "Wikiwiki.example.com",
  ]);
  expect(document.querySelectorAll("img")).toHaveLength(2);
});

it("bookmarks in a group come after its tiles", () => {
  show({
    groups: [
      group("Dev", [tile("Gitea")], {
        links: [{ name: "Docs", href: "https://docs.example.com" }],
      }),
    ],
  });
  expect(
    screen.getAllByRole("listitem").map(({ textContent }) => textContent),
  ).toEqual(["Gitea", "DODocsdocs.example.com"]);
});

describe("the header", () => {
  const Gi = 2 ** 30;
  const usage = {
    usage: [
      {
        name: "home",
        used: { cpu: 2, memory: 8 * Gi },
        total: { cpu: 8, memory: 32 * Gi },
      },
      { name: "node-1", used: null, total: { cpu: 8, memory: 32 * Gi } },
    ],
  };
  const disks = { disks: [{ name: "longhorn", free: 6e11, total: 1e12 }] };
  const weather = { weather: { temperature: 7.5, code: 61, day: true } };
  const header = [
    { cluster: { nodes: true } },
    { longhorn: {} },
    { weather: { label: "Town" } },
  ];
  const sendHeader = (...values: HeaderValues[]) =>
    sendWidgets({
      header: Object.fromEntries(
        values.map((values, index) => [index, { values }]),
      ),
    });

  it("shows the cluster, Longhorn and the weather once they are known", () => {
    show({ header });
    const banner = screen.getByRole("banner");
    expect(banner.textContent).toBe("");
    sendHeader(usage, disks, weather);
    // Memory is what is free, in a text for a mouse and one for touchscreens, of which the styles show one. A node that can't be measured has dashes.
    expect(banner.textContent).toBe(
      "CPU: 25%Free memory: 24 GiB24 of 32 GiB freehomeCPU: -Free memory: -node-1600 GBFree1 TBTotallonghornTown, 7.5°CLight rain",
    );
    screen.getByTitle("Memory of home: 8 GiB of 32 GiB used");
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "https://open-meteo.com/",
    );
    sendPage({
      header: [
        { cluster: {} },
        { longhorn: {} },
        { weather: { units: "imperial" } },
      ],
    });
    expect(banner.textContent).toContain("longhorn7.5°F");
  });

  it("names the widget that has a problem", () => {
    show({ header });
    const error = "Can't connect";
    sendWidgets({ header: { 0: { error }, 1: { error }, 2: { error } } });
    expect(screen.getByRole("banner").textContent).toBe(
      ["Cluster", "Longhorn", "Weather"]
        .map((name) => `${name}: ${error}`)
        .join(""),
    );
  });

  it("ignores numbers of the widget that was in that place before", () => {
    show({ header });
    sendHeader(disks, weather, usage);
    expect(screen.getByRole("banner").textContent).toBe("");
  });

  it("has a clock that ticks", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 27, 9, 5, 59) });
    show({
      header: [{ datetime: { locale: "en-GB", dateStyle: "none" } }],
      headerStyle: "boxedWidgets",
    });
    expect(screen.getByRole("time").textContent).toBe("09:05");
    act(() => void vi.advanceTimersByTime(1_000));
    expect(screen.getByRole("time").textContent).toBe("09:06");
  });
});

describe("the search box", () => {
  const stubSearch = (
    search: Partial<NonNullable<HeaderWidget["search"]>>,
    suggestions: string[] = [],
  ) => {
    const open = vi.fn();
    const assign = vi.fn();
    const ask = vi.fn(async (_: string) => Response.json(suggestions));
    vi.stubGlobal("open", open);
    vi.stubGlobal("fetch", ask);
    show({ header: [{ search: { suggestions: false, ...search } }] });
    vi.stubGlobal("location", { assign, hash: "" });
    return { open, assign, ask };
  };
  const options = () =>
    screen.queryAllByRole("option").map(({ textContent }) => textContent);
  const selected = () =>
    screen.queryByRole("option", { selected: true })?.textContent;

  it("searches in this tab, but not for nothing", async () => {
    const { assign, ask } = stubSearch({});
    await userEvent.type(screen.getByRole("searchbox"), "  {Enter}");
    expect(assign).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole("searchbox"), "a & b ");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(assign).toHaveBeenCalledWith(
      "https://duckduckgo.com/?q=a%20%26%20b",
    );
    expect(ask).not.toHaveBeenCalled();
  });

  it("can open a new tab, which can't reach back to this page", async () => {
    const { open } = stubSearch({ provider: "google", newTab: true });
    await userEvent.type(screen.getByRole("searchbox"), "x{Enter}");
    expect(open).toHaveBeenCalledWith(
      "https://www.google.com/search?q=x",
      "_blank",
      "noopener",
    );
  });

  it("asks for suggestions once typing pauses, through the server", async () => {
    const { ask } = stubSearch({ suggestions: true }, [
      "kubernetes",
      "kubectl",
      "kubectl",
    ]);
    await userEvent.type(screen.getByRole("combobox"), "kub");
    await waitFor(() => expect(options()).toEqual(["kubernetes", "kubectl"]));
    expect(ask.mock.calls.map(([url]) => url)).toEqual([
      "/api/suggestions?q=kub",
    ]);
  });

  it("picks a suggestion with the arrow keys, going round through the typed words", async () => {
    const { assign } = stubSearch({ suggestions: true }, ["one", "two"]);
    const box = screen.getByRole("combobox");
    await userEvent.type(box, "o");
    await waitFor(() => expect(options()).toHaveLength(2));
    const seen = [];
    for (const key of ["Down", "Down", "Down", "Up"]) {
      await userEvent.type(box, `{Arrow${key}}`);
      seen.push(selected());
    }
    expect(seen).toEqual(["one", "two", undefined, "two"]);
    expect(
      document.getElementById(box.getAttribute("aria-activedescendant") ?? "")
        ?.textContent,
    ).toBe("two");
    await userEvent.type(box, "{Enter}");
    expect(assign).toHaveBeenCalledWith("https://duckduckgo.com/?q=two");
    expect(options()).toEqual([]);
  });

  it("picks a suggestion with a click, and closes the list with Escape or by leaving", async () => {
    const { assign } = stubSearch({ suggestions: true }, ["one", "two"]);
    const box = screen.getByRole("combobox");
    const listed = () => waitFor(() => expect(options()).toHaveLength(2));
    await userEvent.type(box, "o");
    await listed();
    await userEvent.type(box, "{Escape}");
    expect(options()).toEqual([]);
    await userEvent.type(box, "n");
    await listed();
    await userEvent.tab();
    expect(options()).toEqual([]);
    await userEvent.type(box, "e");
    await listed();
    await userEvent.click(screen.getByRole("option", { name: "one" }));
    expect(assign).toHaveBeenCalledWith("https://duckduckgo.com/?q=one");
  });

  it("still searches when there are no suggestions to get", async () => {
    const { assign, ask } = stubSearch({ suggestions: true });
    ask.mockRejectedValue(new Error("away"));
    await userEvent.type(screen.getByRole("combobox"), "x");
    await waitFor(() => expect(ask).toHaveBeenCalled());
    await userEvent.type(screen.getByRole("combobox"), "{Enter}");
    expect(assign).toHaveBeenCalledWith("https://duckduckgo.com/?q=x");
  });
});

describe("quick launch", () => {
  const media = group(
    "Media",
    [
      tile("Paperless", {
        href: "https://paper.example.com",
        description: "Documents",
      }),
      tile("Plex", {
        href: "https://plex.example.com",
        description: "Films and shows",
      }),
      tile("Router"),
    ],
    { tab: "Home" },
  );
  const tools = group("Tools", [], {
    tab: "Work",
    groups: [
      group("Inner", [
        tile("Grafana", { href: "https://grafana.example.com" }),
      ]),
    ],
    links: [{ name: "GitHub", href: "https://github.com" }],
  });
  const bookmarks = [
    {
      group: "Read",
      links: [
        {
          name: "Kubernetes docs",
          href: "https://kubernetes.io/docs",
          abbreviation: "K8",
        },
      ],
    },
  ];

  const start = async (page: Partial<Page> = {}) => {
    show({ groups: [media, tools], bookmarks, quickLaunch: true, ...page });
    // It is loaded apart from the page, and shows nothing until it opens.
    await act(() => vi.dynamicImportSettled());
  };
  /** The addresses of the links that were followed. jsdom can't open them. */
  let opened: string[];
  const follow = (event: Event) => {
    const link = (event.target as Element).closest("a");
    if (!link) return;
    event.preventDefault();
    opened.push(link.href);
  };
  beforeEach(() => {
    opened = [];
    window.addEventListener("click", follow);
  });
  afterEach(() => window.removeEventListener("click", follow));
  const input = () =>
    screen.queryByRole<HTMLInputElement>("combobox", { name: "Quick launch" });
  const options = () =>
    screen.queryAllByRole("option").map(({ textContent }) => textContent);

  it("opens the best match for what is typed anywhere on the page", async () => {
    await start();
    expect(input()).toBeNull();
    await userEvent.keyboard("ple");
    expect(input()?.value).toBe("ple");
    expect(options()).toEqual([
      "PlexFilms and showsApp",
      "PaperlessDocumentsApp",
    ]);
    await userEvent.keyboard("{Enter}");
    expect(opened).toEqual(["https://plex.example.com/"]);
    expect(input()).toBeNull();
  });

  it("opens with Ctrl+K and lists what has an address, on every tab", async () => {
    await start();
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(options()).toEqual([
      "PaperlessDocumentsApp",
      "PlexFilms and showsApp",
      "GrafanaApp",
      "GIGitHubBookmark",
      "K8Kubernetes docsBookmark",
    ]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(opened).toEqual(["https://grafana.example.com/"]);
  });

  it("opens with the button for touchscreens, ready to type", async () => {
    await start();
    await userEvent.click(screen.getByRole("button", { name: "Quick launch" }));
    expect(document.activeElement).toBe(input());
    await userEvent.keyboard("graf{Enter}");
    expect(opened).toEqual(["https://grafana.example.com/"]);
    expect(input()).toBeNull();
  });

  it("goes round with the arrow keys, and opens a click", async () => {
    await start();
    await userEvent.keyboard("{Control>}k{/Control}{ArrowUp}");
    const selected = () =>
      document.querySelector("[role=option][data-highlighted]")?.textContent;
    expect(selected()).toBe("K8Kubernetes docsBookmark");
    await userEvent.keyboard("{ArrowDown}");
    expect(selected()).toBe("PaperlessDocumentsApp");
    await userEvent.click(screen.getByRole("option", { name: /GitHub/ }));
    expect(opened).toEqual(["https://github.com/"]);
    expect(input()).toBeNull();
  });

  it("shows the icon of a tile", async () => {
    const plex = tile("Plex", {
      href: "https://plex.example.com",
      icon: "plex",
    });
    await start({ groups: [group("Media", [plex])], bookmarks: [] });
    await userEvent.keyboard("ple");
    const icon = screen.getByRole("option").querySelector("img");
    expect(icon?.src).toMatch(/\/plex\.png$/);
  });

  it("leaves a key alone that something else has handled", async () => {
    await start();
    const handle = (event: Event) => event.preventDefault();
    document.addEventListener("keydown", handle);
    await userEvent.keyboard("p");
    document.removeEventListener("keydown", handle);
    expect(input()).toBeNull();
  });

  it("does not open anything for a space", async () => {
    await start();
    await userEvent.keyboard("{Control>}k{/Control} ");
    expect(input()?.value).toBe(" ");
    expect(opened).toEqual([]);
  });

  it("finds descriptions too, and says when there is nothing", async () => {
    await start();
    await userEvent.keyboard("shows");
    expect(options()).toEqual(["PlexFilms and showsApp"]);
    await userEvent.keyboard("xyz");
    expect(options()).toEqual([]);
    screen.getByText("Nothing found");
  });

  it("starts again after Escape", async () => {
    await start();
    await userEvent.keyboard("ple{Escape}");
    expect(input()).toBeNull();
    await userEvent.keyboard("g");
    expect(input()?.value).toBe("g");
  });

  it("searches the web last, the way the search box does", async () => {
    await start({
      header: [{ search: { suggestions: false } }],
    });
    await userEvent.keyboard("ple");
    expect(options().at(-1)).toBe("DuckDuckGo searchSearch");
    await userEvent.keyboard(" jobs{Enter}");
    expect(opened).toEqual(["https://duckduckgo.com/?q=ple%20jobs"]);
  });

  it("opens a new browser tab with Ctrl+Enter, and for a search that asks for it", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    await start({ header: [{ search: { suggestions: false, newTab: true } }] });
    await userEvent.keyboard("graf{Control>}{Enter}{/Control}");
    expect(open.mock.calls).toEqual([
      ["https://grafana.example.com/", "_blank", "noopener"],
    ]);
    expect(opened).toEqual([]);
    const target = (name: RegExp) =>
      screen.getByRole<HTMLAnchorElement>("option", { name }).target;
    expect(target(/DuckDuckGo/)).toBe("_blank");
    expect(target(/Grafana/)).toBe("");
  });

  it("opens nothing with Ctrl+Enter when nothing is found", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    await start();
    await userEvent.keyboard("xyz{Control>}{Enter}{/Control}");
    screen.getByText("Nothing found");
    expect(open).not.toHaveBeenCalled();
    expect(opened).toEqual([]);
  });

  it("leaves shortcuts, the space bar and typing in the search box alone", async () => {
    await start({ header: [{ search: { suggestions: false } }] });
    await userEvent.keyboard("{Control>}a{/Control}{Alt>}a{/Alt} {ArrowDown}");
    await userEvent.type(screen.getByRole("searchbox"), "ple");
    expect(input()).toBeNull();
  });

  it("can be turned off", async () => {
    await start({ quickLaunch: false });
    await userEvent.keyboard("ple{Control>}k{/Control}");
    expect(input()).toBeNull();
    expect(screen.queryByRole("button", { name: "Quick launch" })).toBeNull();
  });
});

const Broken = () => {
  throw undefined;
};

describe("a page that can't be drawn", () => {
  it("says so, and is tried again when it changes", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Stands in for a fault in kubepage.
    show({ groups: [null as unknown as Group] });
    screen.getByRole("heading", { name: "Can't show this page" });
    screen.getByText(/^TypeError: /);

    sendPage({ groups: [group("Media", [tile("Plex")])] });
    screen.getByText("Plex");
    expect(screen.queryByText("Can't show this page")).toBeNull();
  });

  it("says so even when what was thrown is not an error", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <Failure data={1}>
        <Broken />
      </Failure>,
    );
    screen.getByText("Unknown error");
  });
});
