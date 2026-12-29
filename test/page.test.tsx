// @vitest-environment jsdom
import { render as renderTo } from "@solidjs/web";
import { screen, waitFor, within } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { flush } from "solid-js";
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

let unmount = () => {};
const render = (page: Parameters<typeof renderTo>[0]) => {
  const container = document.body.appendChild(document.createElement("div"));
  const dispose = renderTo(page, container);
  unmount = () => {
    dispose();
    container.remove();
    unmount = () => {};
  };
  flush();
  return { container, unmount };
};
/** Does something and draws what changed. */
const act = (change: () => void) => {
  change();
  flush();
};

/** The system's light or dark setting. */
const system = Object.assign(new EventTarget(), { matches: false });

beforeEach(() => {
  Events.opened = [];
  system.matches = false;
  window.location.hash = "";
  vi.stubGlobal("EventSource", Events);
  vi.stubGlobal("matchMedia", () => system);
  // jsdom has no modal dialogs, and does not close one with Escape.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
    this.querySelector<HTMLElement>("[autofocus]")?.focus();
    this.addEventListener("keydown", ({ key }) => {
      if (key === "Escape") this.close();
    });
  };
  HTMLDialogElement.prototype.close = function () {
    this.dispatchEvent(new Event("close"));
  };
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  unmount();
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
  render(() => <App />);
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
    const { container } = render(() => <App />);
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
    render(() => <App />);
    send("page", { dashboard: { namespace: "web", name: "main" }, page: null });
    expect(screen.getByRole("main").textContent).toContain(
      "Create a Dashboard named main in the web namespace",
    );
  });

  it("connects again after an error the browser gives up on, and only then", () => {
    vi.useFakeTimers();
    const { unmount } = render(() => <App />);
    Events.current.onerror();
    vi.advanceTimersByTime(60_000);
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

  it("show the pods and the monitor", () => {
    show({
      groups: [
        group("Media", [
          tile("A", { pods: "running", monitored: true }),
          tile("B", { pods: "partial", monitored: true }),
        ]),
      ],
    });
    expect(card("A").queryByText(/Site/)).toBeNull();
    sendWidgets({
      monitors: {
        "default/A": { values: { up: true, milliseconds: 12 } },
        "default/B": { values: { up: false } },
      },
    });
    const badges = (name: string) =>
      card(name)
        .getAllByText(/^(Pods|Site):/)
        .map((label) => label.parentElement);
    expect(badges("A").map((badge) => badge?.textContent)).toEqual([
      "Site: Up 12 ms",
      "Pods: running",
    ]);
    expect(badges("A")[0]?.title).toBe("12 ms");
    expect(badges("B").map((badge) => badge?.textContent)).toEqual([
      "Site: Down",
      "Pods: partial",
    ]);
    sendWidgets({
      monitors: { "default/B": { values: { up: false, untrusted: true } } },
    });
    expect(badges("B")[0]?.textContent).toBe("Site: Bad certificate");
  });

  it("colour an icon that is one shape, with the page's colour or its own", () => {
    render(() => <App />);
    const shape = (icon: string) => {
      sendPage({ groups: [group("Media", [tile("Plex", { icon })])] });
      return document.querySelector<HTMLElement>("li span[aria-hidden]");
    };
    expect(shape("mdi-play")?.className).toContain("from-page-400");
    const own = shape("mdi-play-#ff0000");
    expect(own?.className).not.toContain("from-page-400");
    expect(own?.style.backgroundColor).toBe("rgb(255, 0, 0)");
  });

  it("leave a gap for an icon that does not load, until the icon changes", () => {
    const show = (icon: string) =>
      sendPage({ groups: [group("Media", [tile("Plex", { icon })])] });
    render(() => <App />);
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

  it("follow changes inside a group and in the bookmarks", () => {
    const send = (...names: string[]) =>
      sendPage({
        groups: [
          group("Outer", [], {
            groups: names.map((name) =>
              group(name, [tile(`in ${name}`, { labels: ["Films"] })], {
                links: [{ name: `link ${name}`, href: "https://a.example" }],
              }),
            ),
          }),
        ],
        bookmarks: names.map((name) => ({
          group: `read ${name}`,
          links: names.map((link) => ({ name: link, href: "not an address" })),
        })),
      });
    render(() => <App />);
    send("One", "Two");
    sendWidgets({ tiles: { "default/in One": { values: [412] } } });
    const first = card("in One");
    first.getByText("412");

    send("Two", "One", "Three");
    expect(
      screen.getAllByText(/^in /).map(({ textContent }) => textContent),
    ).toEqual(["in Two", "in One", "in Three"]);
    // The same element, only moved.
    first.getByText("412");
    screen.getByRole("button", { name: "read Three" });
    expect(screen.getAllByText("Three", { selector: "a *" })).toHaveLength(3);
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
    await userEvent.click(screen.getByRole("button", { name: "Work" }));
    await waitFor(() => expect(shown()).toEqual(["Always", "Grafana"]));
    expect(
      screen.getByRole("button", { name: "Work" }).getAttribute("aria-current"),
    ).toBe("page");
    expect(window.location.hash).toBe("#Work");
  });

  it("keep a group folded while another tab shows", async () => {
    show({ groups });
    const heading = () => screen.getByRole("button", { name: "Media" });
    await userEvent.click(heading());
    await userEvent.click(screen.getByRole("button", { name: "Work" }));
    await waitFor(() => expect(shown()).toEqual(["Always", "Grafana"]));
    await userEvent.click(screen.getByRole("button", { name: "Fun & games" }));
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
    { cluster: {} },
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

  it("shows nothing in use on a node without a size", () => {
    show({ header: [{ cluster: {} }] });
    const none = { cpu: 0, memory: 0 };
    sendHeader({ usage: [{ name: "node", used: none, total: none }] });
    expect(screen.getByRole("banner").textContent).toContain("CPU: 0%");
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
    const assign = vi.fn();
    show({ groups: [media, tools], bookmarks, quickLaunch: true, ...page });
    vi.stubGlobal("location", { assign, hash: "" });
    // It is loaded apart from the page, and shows nothing until it opens.
    await vi.dynamicImportSettled();
    flush();
    return assign;
  };
  const input = () =>
    screen.queryByRole<HTMLInputElement>("combobox", { name: "Quick launch" });
  const options = () =>
    screen.queryAllByRole("option").map(({ textContent }) => textContent);

  it("opens the best match for what is typed anywhere on the page", async () => {
    const assign = await start();
    expect(input()).toBeNull();
    await userEvent.keyboard("ple");
    expect(input()?.value).toBe("ple");
    expect(options()).toEqual([
      "PlexFilms and showsApp",
      "PaperlessDocumentsApp",
    ]);
    await userEvent.keyboard("{Enter}");
    expect(assign.mock.calls).toEqual([["https://plex.example.com"]]);
    expect(input()).toBeNull();
  });

  it("opens with Ctrl+K and lists what has an address, on every tab", async () => {
    const assign = await start();
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(options()).toEqual([
      "PaperlessDocumentsApp",
      "PlexFilms and showsApp",
      "GrafanaApp",
      "GIGitHubBookmark",
      "K8Kubernetes docsBookmark",
    ]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(assign).toHaveBeenCalledWith("https://grafana.example.com");
  });

  it("opens with the button for touchscreens, ready to type", async () => {
    const assign = await start();
    await userEvent.click(screen.getByRole("button", { name: "Quick launch" }));
    expect(document.activeElement).toBe(input());
    await userEvent.keyboard("graf{Enter}");
    expect(assign.mock.calls).toEqual([["https://grafana.example.com"]]);
    expect(input()).toBeNull();
  });

  it("goes round with the arrow keys, and opens a click", async () => {
    const assign = await start();
    await userEvent.keyboard("{Control>}k{/Control}{ArrowUp}");
    const selected = () =>
      document.querySelector("[role=option][data-highlighted]")?.textContent;
    expect(selected()).toBe("K8Kubernetes docsBookmark");
    await userEvent.keyboard("{ArrowDown}");
    expect(selected()).toBe("PaperlessDocumentsApp");
    await userEvent.click(screen.getByRole("option", { name: /GitHub/ }));
    expect(assign.mock.calls).toEqual([["https://github.com"]]);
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
    const assign = await start();
    await userEvent.keyboard("{Control>}k{/Control} ");
    expect(input()?.value).toBe(" ");
    expect(assign).not.toHaveBeenCalled();
  });

  it("finds descriptions too, and says when there is nothing", async () => {
    await start();
    await userEvent.keyboard("shows");
    expect(options()).toEqual(["PlexFilms and showsApp"]);
    await userEvent.keyboard("xyz");
    expect(options()).toEqual([]);
    screen.getByText("Nothing found");
  });

  it("has nothing to choose or open when nothing is found", async () => {
    const assign = await start();
    await userEvent.keyboard("xyz{ArrowDown}{Enter}");
    expect(input()?.value).toBe("xyz");
    expect(input()?.hasAttribute("aria-activedescendant")).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it("closes with a click beside it, but not with one on it", async () => {
    await start();
    await userEvent.keyboard("xyz");
    await userEvent.click(screen.getByText("Nothing found"));
    expect(input()).not.toBeNull();
    // The browser gives a click on the backdrop to the dialog itself.
    await userEvent.click(screen.getByRole("dialog"));
    expect(input()).toBeNull();
  });

  it("starts again after Escape", async () => {
    await start();
    await userEvent.keyboard("ple{Escape}");
    expect(input()).toBeNull();
    await userEvent.keyboard("g");
    expect(input()?.value).toBe("g");
  });

  it("searches the web last, the way the search box does", async () => {
    const assign = await start({
      header: [{ search: { suggestions: false } }],
    });
    await userEvent.keyboard("ple");
    expect(options().at(-1)).toBe("DuckDuckGo searchSearch");
    await userEvent.keyboard(" jobs{Enter}");
    expect(assign).toHaveBeenCalledWith("https://duckduckgo.com/?q=ple%20jobs");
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
  it("says so when it could be drawn before, and recovers", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    show({ groups: [group("Media", [tile("Plex")])] });
    screen.getByText("Plex");
    sendPage({ groups: [null as unknown as Group] });
    screen.getByRole("heading", { name: "Can't show this page" });
    sendPage({ groups: [group("Media", [tile("Stash")])] });
    screen.getByText("Stash");
    expect(screen.queryByText("Can't show this page")).toBeNull();
  });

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
    render(() => (
      <Failure data={1}>
        <Broken />
      </Failure>
    ));
    screen.getByText("Unknown error");
  });
});
