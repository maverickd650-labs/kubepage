import type { KubernetesObject } from "@kubernetes/client-node";
import type { DashboardSpec, TileSpec } from "../shared/crds.gen";
import type { Group, Page, Tile } from "../shared/page";

export type DashboardResource = KubernetesObject & { spec: DashboardSpec };
export type TileResource = KubernetesObject & { spec: TileSpec };

export function buildPage(dashboard: DashboardResource, tiles: TileResource[]): Page {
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
    .filter((tile) => (tile.spec.dashboard ?? "home") === dashboard.metadata?.name)
    .map((tile) => ({ tile: toTile(tile), group: tile.spec.group, order: tile.spec.order ?? 0 }))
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

function toTile({ metadata, spec }: TileResource): Tile {
  const name = metadata?.name ?? "";
  return {
    id: `${metadata?.namespace}/${name}`,
    name: spec.name ?? name,
    description: spec.description,
    icon: spec.icon,
    href: spec.href,
  };
}

// A fixed locale, so every replica puts the tiles in the same order.
function compare(a: string, b: string): number {
  return a.localeCompare(b, "en");
}
