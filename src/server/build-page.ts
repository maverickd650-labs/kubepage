import type { Group, Page, Tile } from "../shared/page";
import type { DashboardResource, TileResource } from "./kinds";
import type { ResolvedTile } from "./resolve-tile";

export function belongsTo(tile: TileResource, dashboard: DashboardResource): boolean {
  return (tile.spec.dashboard ?? "home") === dashboard.metadata?.name;
}

/** Puts the dashboard's own tiles into its groups. */
export function buildPage(dashboard: DashboardResource, tiles: ResolvedTile[]): Page {
  const { spec } = dashboard;
  const groups = new Map<string, Group>(
    (spec.groups ?? []).map((group) => [
      group.name,
      {
        name: group.name,
        icon: group.icon,
        tab: group.tab,
        style: group.style ?? "column",
        columns: group.columns ?? 4,
        tiles: [],
      },
    ]),
  );

  const own = tiles
    .map((tile) => ({ tile: toTile(tile), group: tile.resource.spec.group, order: tile.resource.spec.order ?? 0 }))
    .sort((a, b) => a.order - b.order || compare(a.tile.name, b.tile.name) || compare(a.tile.id, b.tile.id));

  const unlisted = [...new Set(own.map(({ group }) => group))].filter((name) => !groups.has(name));
  for (const name of unlisted.sort(compare)) {
    groups.set(name, { name, style: "column", columns: 4, tiles: [] });
  }
  for (const { tile, group } of own) groups.get(group)?.tiles.push(tile);

  return {
    title: spec.title ?? "Home",
    theme: spec.theme ?? "auto",
    color: spec.color ?? "slate",
    headerStyle: spec.headerStyle ?? "underlined",
    header: spec.header ?? [],
    groups: [...groups.values()].filter((group) => group.tiles.length > 0),
    bookmarks: spec.bookmarks ?? [],
  };
}

function toTile({ resource: { metadata, spec }, href, pods }: ResolvedTile): Tile {
  const name = metadata?.name ?? "";
  return {
    id: `${metadata?.namespace}/${name}`,
    name: spec.name ?? name,
    description: spec.description,
    icon: spec.icon,
    href,
    pods,
  };
}

// A fixed locale, so every replica puts the tiles in the same order.
function compare(a: string, b: string): number {
  return a.localeCompare(b, "en");
}
