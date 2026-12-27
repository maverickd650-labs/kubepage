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
  /** What each number of the tile's widget means. The numbers come in a WidgetsMessage. */
  labels?: string[];
}

export type PodStatus = "running" | "partial" | "down" | "not found";

/** A null is something the app has no answer for. */
export type WidgetValue = number | string | { bytes: number } | { seconds: number } | null;

export type WidgetState = { values: WidgetValue[] } | { error: string };

/** Sent to the browser. By the id of the tile, without those that have not been read yet. */
export type WidgetsMessage = Record<string, WidgetState>;

/** Sent to the browser. page is null while the Dashboard does not exist. */
export interface PageMessage {
  dashboard: { namespace: string; name: string };
  page: Page | null;
}
