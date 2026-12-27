import { describe, expect, it } from "vitest";
import type { DashboardSpec, TileSpec } from "../src/shared/crds.gen";
import { belongsTo, buildPage } from "../src/server/build-page";

const dashboard = (spec: DashboardSpec = {}) => ({ metadata: { name: "home", namespace: "default" }, spec });
const tile = (name: string, spec: Partial<TileSpec> = {}, namespace = "default") => ({
  resource: { metadata: { name, namespace }, spec: { group: "Apps", ...spec } },
});
const names = (page: ReturnType<typeof buildPage>) =>
  page.groups.map((group) => [group.name, ...group.tiles.map(({ name }) => name)]);

describe("buildPage", () => {
  it("sorts tiles by order and then by name, whatever order they arrive in", () => {
    const tiles = [tile("b"), tile("last", { order: 5 }), tile("a"), tile("first", { order: -1 })];
    const expected = [["Apps", "first", "a", "b", "last"]];
    expect(names(buildPage(dashboard(), tiles))).toEqual(expected);
    expect(names(buildPage(dashboard(), tiles.reverse()))).toEqual(expected);
  });

  it("puts listed groups first, then the others by name, and leaves out empty ones", () => {
    const page = buildPage(dashboard({ groups: [{ name: "Z" }, { name: "Empty" }] }), [
      tile("one", { group: "C" }),
      tile("two", { group: "B" }),
      tile("three", { group: "Z" }),
    ]);
    expect(names(page)).toEqual([["Z", "three"], ["B", "two"], ["C", "one"]]);
  });

  it("keeps tiles with the same name in different namespaces apart", () => {
    const page = buildPage(dashboard(), [tile("web", {}, "b"), tile("web", {}, "a")]);
    expect(page.groups[0]?.tiles.map(({ id }) => id)).toEqual(["a/web", "b/web"]);
  });
});

it("a tile belongs to the dashboard it names, or to home", () => {
  expect(belongsTo(tile("a").resource, dashboard())).toBe(true);
  expect(belongsTo(tile("a", { dashboard: "home" }).resource, dashboard())).toBe(true);
  expect(belongsTo(tile("a", { dashboard: "work" }).resource, dashboard())).toBe(false);
});
