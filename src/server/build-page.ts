import type { DashboardSpec } from "../shared/crds.gen";
import type { Group, Page, Tile } from "../shared/page";
import type { DashboardResource, TileResource } from "./kinds";
import type { ResolvedTile } from "./resolve-tile";

type GroupSpec = NonNullable<DashboardSpec["groups"]>[number];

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
  dashboard: DashboardResource,
  tiles: ResolvedTile[],
): Page {
  const { spec } = dashboard;
  const newGroup = (name: string, options: Partial<GroupSpec> = {}): Group => ({
    name,
    showName: options.showName ?? true,
    icon: options.icon,
    tab: options.tab,
    style: options.style ?? "column",
    columns: options.columns ?? 4,
    tiles: [],
    links: [],
    groups: [],
  });
  const groups = new Map(
    (spec.groups ?? []).map((group) => [
      group.name,
      newGroup(group.name, group),
    ]),
  );
  const parents = new Map(
    (spec.groups ?? []).map(({ name, parent }) => [
      name,
      parent && groups.get(parent),
    ]),
  );

  const bookmarks = (spec.bookmarks ?? []).filter(({ group, links }) => {
    groups.get(group)?.links.push(...links);
    return !groups.has(group);
  });

  const own = tiles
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

  const unlisted = [...new Set(own.map(({ group }) => group))].filter(
    (name) => !groups.has(name),
  );
  for (const name of unlisted.sort(compare)) {
    groups.set(name, newGroup(name));
  }
  for (const { tile, group } of own) groups.get(group)?.tiles.push(tile);
  const hasItems = (group: Group) =>
    group.tiles.length > 0 || group.links.length > 0;
  for (const [name, group] of groups) {
    const parent = parents.get(name);
    if (parent && hasItems(group)) parent.groups.push(group);
  }

  return {
    title: spec.title ?? "Home",
    theme: spec.theme ?? "auto",
    color: spec.color ?? "slate",
    headerStyle: spec.headerStyle ?? "underlined",
    header: (spec.header ?? []).map(({ weather, search, ...widget }) => {
      if (weather)
        return { weather: { label: weather.label, units: weather.units } };
      if (!search) return widget;
      const { suggestionsUrl, ...options } = search;
      return {
        search: { ...options, suggestions: suggestionsUrl !== undefined },
      };
    }),
    groups: [...groups.values()].filter(
      (group) =>
        !parents.get(group.name) &&
        (hasItems(group) || group.groups.length > 0),
    ),
    bookmarks,
    background: spec.background && {
      image: spec.background.image,
      opacity: spec.background.opacity ?? 100,
    },
    fullWidth: spec.fullWidth ?? false,
    equalHeights: spec.equalHeights ?? false,
    quickLaunch: spec.quickLaunch ?? true,
  };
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
function compare(a: string, b: string): number {
  return a.localeCompare(b, "en");
}
