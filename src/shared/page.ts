import type { DashboardSpec } from "../crds/dashboard";
import type { TileSpec } from "../crds/tile";

/** Everything the browser needs to draw the page. Built on the server from the custom resources. */
export interface Page {
  title: string;
  theme: NonNullable<DashboardSpec["theme"]>;
  color: NonNullable<DashboardSpec["color"]>;
  headerStyle: NonNullable<DashboardSpec["headerStyle"]>;
  header: HeaderWidget[];
  groups: Group[];
  /** The bookmarks that have no group among those above. */
  bookmarks: NonNullable<DashboardSpec["bookmarks"]>;
  background?: { image: string; opacity: number };
  fullWidth: boolean;
  equalHeights: boolean;
  quickLaunch: boolean;
}

type HeaderSpec = NonNullable<DashboardSpec["header"]>[number];

type SearchSpec = NonNullable<HeaderSpec["search"]>;

/** As in the Dashboard, but without the coordinates and the address of the suggestions: whoever opens the page need not know them. */
export type HeaderWidget = Omit<HeaderSpec, "weather" | "search"> & {
  search?: Omit<SearchSpec, "suggestionsUrl"> & { suggestions: boolean };
  weather?: Pick<NonNullable<HeaderSpec["weather"]>, "label" | "units">;
};

export type Link = NonNullable<
  DashboardSpec["bookmarks"]
>[number]["links"][number];

export interface Group {
  name: string;
  /** False to leave out the heading. */
  showName: boolean;
  icon?: string;
  tab?: string;
  style: "column" | "row";
  columns: number;
  tiles: Tile[];
  /** Bookmarks that go in this group, after its tiles. */
  links: Link[];
  /** Groups inside this one, which come before its tiles. */
  groups: Group[];
}

export interface Tile extends Pick<TileSpec, "description" | "icon" | "href"> {
  /** namespace/name of the resource, unique across the page. */
  id: string;
  name: string;
  /** Left out when the tile has no podLabels, or while pods can't be read. */
  pods?: PodStatus;
  /** What each number of the tile's widget means. The numbers come in a WidgetsMessage. */
  labels?: string[];
  /** True when the tile has a monitor. The answer comes in a WidgetsMessage. */
  monitored?: true;
}

export interface Monitor {
  up: boolean;
  milliseconds?: number;
  /** True when it is down because its TLS certificate is not trusted. */
  untrusted?: true;
}

export type PodStatus = "running" | "partial" | "down" | "not found";

/** A null is something the app has no answer for. */
export type WidgetValue =
  | number
  | string
  | { bytes: number }
  | { seconds: number }
  | { percent: number }
  | null;

export type State<Values> = { values: Values } | { error: string };
export type WidgetState = State<WidgetValue[]>;
export type HeaderState = State<HeaderValues>;

export type HeaderValues =
  { usage: Usage[] } | { disks: Disk[] } | { weather: Weather };

/** The cluster or one node. CPU is in cores and memory in bytes. */
export interface Usage {
  name: string;
  /** Null when metrics-server knows nothing about the node, for example because it is down. */
  used: { cpu: number; memory: number } | null;
  total: { cpu: number; memory: number };
}

/** All of Longhorn's disks or those of one node, in bytes. */
export interface Disk {
  name: string;
  free: number;
  total: number;
}

export interface Weather {
  temperature: number;
  /** WMO weather code. */
  code: number;
  day: boolean;
}

/** Sent to the browser. Widgets that have not been read yet are left out. */
export interface WidgetsMessage {
  /** By the id of the tile. */
  tiles: Record<string, WidgetState>;
  /** By the id of the tile. */
  monitors: Record<string, State<Monitor>>;
  /** By place in the header. */
  header: Record<string, HeaderState>;
}

/** Sent to the browser. page is null while the Dashboard does not exist. */
export interface PageMessage {
  dashboard: { namespace: string; name: string };
  page: Page | null;
}
