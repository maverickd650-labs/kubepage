import type { DashboardSpec, TileSpec } from "./crds.gen";

/** Everything the browser needs to draw the page. Built on the server from the custom resources. */
export interface Page {
  title: string;
  theme: NonNullable<DashboardSpec["theme"]>;
  color: NonNullable<DashboardSpec["color"]>;
  headerStyle: NonNullable<DashboardSpec["headerStyle"]>;
  header: HeaderWidget[];
  groups: Group[];
  bookmarks: NonNullable<DashboardSpec["bookmarks"]>;
}

export type HeaderWidget = NonNullable<DashboardSpec["header"]>[number];

export interface Group {
  name: string;
  icon?: string;
  tab?: string;
  style: "column" | "row";
  columns: number;
  tiles: Tile[];
}

export interface Tile extends Pick<TileSpec, "description" | "icon" | "href"> {
  /** namespace/name of the resource, unique across the page. */
  id: string;
  name: string;
  /** Left out when the tile has no podLabels, or while pods can't be read. */
  pods?: PodStatus;
}

export type PodStatus = "running" | "partial" | "down" | "not found";

/** Sent to the browser. page is null while the Dashboard does not exist. */
export interface PageMessage {
  dashboard: { namespace: string; name: string };
  page: Page | null;
}
