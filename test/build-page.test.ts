import { describe, expect, it } from "vitest";
import type { DashboardSpec } from "../src/crds/dashboard";
import type { TileSpec } from "../src/crds/tile";
import { belongsTo, buildPage } from "../src/server/build-page";

const dashboard = (spec: DashboardSpec = {}) => ({
  metadata: { name: "home", namespace: "default" },
  spec,
});
const tile = (
  name: string,
  spec: Partial<TileSpec> = {},
  namespace = "default",
) => ({
  resource: { metadata: { name, namespace }, spec: { group: "Apps", ...spec } },
});
const names = (page: ReturnType<typeof buildPage>) =>
  page.groups.map((group) => [
    group.name,
    ...group.tiles.map(({ name }) => name),
  ]);

describe("buildPage", () => {
  it("sorts tiles by order and then by name, whatever order they arrive in", () => {
    const tiles = [
      tile("b"),
      tile("last", { order: 5 }),
      tile("a"),
      tile("first", { order: -1 }),
    ];
    const expected = [["Apps", "first", "a", "b", "last"]];
    expect(names(buildPage(dashboard(), tiles))).toEqual(expected);
    expect(names(buildPage(dashboard(), tiles.reverse()))).toEqual(expected);
  });

  it("sorts numbers in names by their value", () => {
    const tiles = ["App 10", "App 2", "App 1", "App 01"].map((name) =>
      tile(name, { group: name }),
    );
    const sorted = [["App 01"], ["App 1"], ["App 2"], ["App 10"]];
    const groups = (page: ReturnType<typeof buildPage>) =>
      page.groups.map(({ name }) => [name]);
    expect(groups(buildPage(dashboard(), tiles))).toEqual(sorted);
    expect(groups(buildPage(dashboard(), tiles.reverse()))).toEqual(sorted);
    const together = tiles.map(({ resource }) => tile(resource.metadata.name));
    expect(names(buildPage(dashboard(), together))).toEqual([
      ["Apps", ...sorted.flat()],
    ]);
  });

  it("puts listed groups first, then the others by name, and leaves out empty ones", () => {
    const page = buildPage(
      dashboard({ groups: [{ name: "Z" }, { name: "Empty" }] }),
      [
        tile("one", { group: "C" }),
        tile("two", { group: "B" }),
        tile("three", { group: "Z" }),
      ],
    );
    expect(names(page)).toEqual([
      ["Z", "three"],
      ["B", "two"],
      ["C", "one"],
    ]);
  });

  it("puts groups inside their parent, and leaves out a parent with nothing in it", () => {
    const groups = [
      { name: "Media", showName: false, tab: "Home" },
      { name: "Books", parent: "Media" },
      { name: "Video", parent: "Media" },
      { name: "Empty" },
      { name: "Also empty", parent: "Empty" },
    ];
    const page = buildPage(dashboard({ groups }), [
      tile("one", { group: "Video" }),
      tile("two", { group: "Books" }),
    ]);
    expect(names(page)).toEqual([["Media"]]);
    expect(page.groups[0]).toMatchObject({ showName: false, tab: "Home" });
    expect(
      page.groups[0]?.groups.map(({ name, tiles }) => [name, tiles[0]?.name]),
    ).toEqual([
      ["Books", "two"],
      ["Video", "one"],
    ]);
  });

  it("shows bookmarks in the group they are named after, and the others below", () => {
    const links = [{ name: "Docs", href: "https://example.com" }];
    const page = buildPage(
      dashboard({
        groups: [
          { name: "Read", icon: "mdi-book" },
          { name: "Outer" },
          { name: "Inner", parent: "Outer" },
        ],
        bookmarks: ["Read", "Inner", "Other"].map((group) => ({
          group,
          links,
        })),
      }),
      [],
    );
    expect(page.groups.map(({ name, links }) => [name, links])).toEqual([
      ["Read", links],
      ["Outer", []],
    ]);
    expect(page.groups[1]?.groups[0]).toMatchObject({ name: "Inner", links });
    expect(page.bookmarks).toEqual([{ group: "Other", links }]);
  });

  it("keeps bookmarks below the tiles when only a tile names their group", () => {
    const bookmarks = [
      { group: "Apps", links: [{ name: "Docs", href: "https://example.com" }] },
    ];
    const page = buildPage(dashboard({ bookmarks }), [tile("one")]);
    expect(page.groups[0]?.links).toEqual([]);
    expect(page.bookmarks).toEqual(bookmarks);
  });

  it("shows the background at full strength unless the Dashboard says otherwise", () => {
    const image = "https://example.com/a.jpg";
    const background = (opacity?: number) =>
      buildPage(dashboard({ background: { image, opacity } }), []).background;
    expect(background()).toEqual({ image, opacity: 100 });
    expect(background(0)).toEqual({ image, opacity: 0 });
    expect(buildPage(dashboard(), []).background).toBeUndefined();
  });

  it("passes on header widgets that hold nothing private as they are", () => {
    const header = [{ datetime: { hour12: false } }, { cluster: {} }];
    expect(buildPage(dashboard({ header }), []).header).toEqual(header);
  });

  it("has quick launch unless the Dashboard turns it off", () => {
    expect(buildPage(dashboard(), []).quickLaunch).toBe(true);
    expect(buildPage(dashboard({ quickLaunch: false }), []).quickLaunch).toBe(
      false,
    );
  });

  it("keeps tiles with the same name in different namespaces apart", () => {
    const page = buildPage(dashboard(), [
      tile("web", {}, "b"),
      tile("web", {}, "a"),
    ]);
    expect(page.groups[0]?.tiles.map(({ id }) => id)).toEqual([
      "a/web",
      "b/web",
    ]);
  });
});

it("a tile belongs to the dashboard it names, or to home", () => {
  expect(belongsTo(tile("a").resource, dashboard())).toBe(true);
  expect(
    belongsTo(tile("a", { dashboard: "home" }).resource, dashboard()),
  ).toBe(true);
  expect(
    belongsTo(tile("a", { dashboard: "work" }).resource, dashboard()),
  ).toBe(false);
});
