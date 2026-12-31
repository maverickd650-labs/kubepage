import type { DashboardSpec } from "../crds/dashboard";
import type { Group, HeaderWidget, Page, Tile } from "../shared/page";
import type { DashboardResource, TileResource } from "./kinds";
import type { ResolvedTile } from "./resolve-tile";

type GroupSpec = NonNullable<DashboardSpec["groups"]>[number];

/** By name, in the order they appear. */
type Groups = Map<string, Group>;

export function belongsTo(
  tile: TileResource,
  dashboard: DashboardResource,
): boolean {
  return dashboardOf(tile) === dashboard.metadata?.name;
}

const dashboardOf = ({ spec }: TileResource) => spec.dashboard ?? "home";

/** The tiles that no kubepage can show, because their Dashboard is in no namespace. */
export function withoutDashboard(
  tiles: TileResource[],
  dashboards: DashboardResource[],
): ResolvedTile[] {
  const names = new Set(dashboards.map(({ metadata }) => metadata?.name));
  return tiles
    .filter((tile) => !names.has(dashboardOf(tile)))
    .map((resource) => {
      const message = `There is no Dashboard named ${dashboardOf(resource)} in any namespace.`;
      return { resource, problem: { reason: "DashboardNotFound", message } };
    });
}

/** Puts the dashboard's own tiles into its groups. */
export function buildPage(
  { spec }: DashboardResource,
  tiles: ResolvedTile[],
): Page {
  const listed = spec.groups ?? [];
  const groups: Groups = new Map(
    listed.map((group) => [group.name, newGroup(group.name, group)]),
  );
  // Before the tiles, which add groups that take no bookmarks.
  const bookmarks = addBookmarks(groups, spec.bookmarks ?? []);
  addTiles(groups, tiles);

  return {
    ...toSettings(spec),
    header: (spec.header ?? []).map(toHeaderWidget),
    groups: nestGroups(groups, listed),
    bookmarks,
    background: spec.background && toBackground(spec.background),
  };
}

function newGroup(name: string, options: Partial<GroupSpec> = {}): Group {
  return {
    name,
    showName: options.showName ?? true,
    icon: options.icon,
    tab: options.tab,
    style: options.style ?? "column",
    columns: options.columns ?? 4,
    tiles: [],
    links: [],
    groups: [],
  };
}

/** Returns the bookmarks that have no group to go in. */
function addBookmarks(
  groups: Groups,
  bookmarks: Page["bookmarks"],
): Page["bookmarks"] {
  return bookmarks.filter(({ group, links }) => {
    groups.get(group)?.links.push(...links);
    return !groups.has(group);
  });
}

/** Adds the groups that only the tiles name after the others, by name. */
function addTiles(groups: Groups, tiles: ResolvedTile[]): void {
  const sorted = tiles
    .map((tile) => ({
      tile: toTile(tile),
      group: tile.resource.spec.group,
      order: tile.resource.spec.order ?? 0,
    }))
    .sort(
      (a, b) =>
        a.order - b.order ||
        compare(a.tile.name, b.tile.name) ||
        compare(a.tile.id, b.tile.id),
    );

  const unlisted = [...new Set(sorted.map(({ group }) => group))].filter(
    (name) => !groups.has(name),
  );
  for (const name of unlisted.sort(compare)) {
    groups.set(name, newGroup(name));
  }
  for (const { tile, group } of sorted) groups.get(group)?.tiles.push(tile);
}

/** Puts groups inside their parents. Returns the outer ones, without those that have nothing to show. */
function nestGroups(groups: Groups, listed: GroupSpec[]): Group[] {
  const parents = new Map(
    listed.map(({ name, parent }) => [name, parent && groups.get(parent)]),
  );
  for (const [name, group] of groups) {
    const parent = parents.get(name);
    if (parent && hasItems(group)) parent.groups.push(group);
  }
  return [...groups.values()].filter(
    (group) =>
      !parents.get(group.name) && (hasItems(group) || group.groups.length > 0),
  );
}

const hasItems = ({ tiles, links }: Group) =>
  tiles.length > 0 || links.length > 0;

function toSettings(
  spec: DashboardSpec,
): Omit<Page, "header" | "groups" | "bookmarks" | "background"> {
  return {
    title: spec.title ?? "Home",
    theme: spec.theme ?? "auto",
    color: spec.color ?? "slate",
    headerStyle: spec.headerStyle ?? "underlined",
    fullWidth: spec.fullWidth ?? false,
    equalHeights: spec.equalHeights ?? false,
    quickLaunch: spec.quickLaunch ?? true,
  };
}

function toBackground({
  image,
  opacity = 100,
}: NonNullable<DashboardSpec["background"]>): Page["background"] {
  return { image, opacity };
}

/** Leaves out what whoever opens the page need not know. */
function toHeaderWidget({
  weather,
  search,
  ...widget
}: NonNullable<DashboardSpec["header"]>[number]): HeaderWidget {
  if (weather)
    return { weather: { label: weather.label, units: weather.units } };
  if (!search) return widget;
  const { suggestionsUrl, ...options } = search;
  return { search: { ...options, suggestions: suggestionsUrl !== undefined } };
}

/** Unique across the page. */
export function tileId({ metadata }: TileResource): string {
  return `${metadata?.namespace}/${metadata?.name}`;
}

function toTile({ resource, href, pods, widget }: ResolvedTile): Tile {
  const { metadata, spec } = resource;
  return {
    id: tileId(resource),
    name: spec.name ?? metadata?.name ?? "",
    description: spec.description,
    icon: spec.icon,
    href,
    pods,
    labels: widget?.labels,
    monitored: spec.monitor && true,
  };
}

// A fixed locale, so every replica puts the tiles in the same order.
const byLetter = new Intl.Collator("en");
const byNumber = new Intl.Collator("en", { numeric: true });

/** Puts "App 2" before "App 10". By letter when that finds no difference, as between "App 1" and "App 01". */
function compare(a: string, b: string): number {
  return byNumber.compare(a, b) || byLetter.compare(a, b);
}
