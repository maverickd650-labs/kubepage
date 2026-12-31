import type { KubeConfig } from "@kubernetes/client-node";
import type { DashboardSpec } from "../../crds/dashboard";
import type {
  HeaderValues,
  Monitor,
  WidgetsMessage,
  WidgetValue,
} from "../../shared/page";
import { tileId } from "../build-page";
import type { Delays } from "../delays";
import { Feed } from "../feed";
import type { ResolvedTile } from "../resolve-tile";
import { headerReader } from "./header";
import { checkAddress } from "./monitor";
import { Poller, type Source } from "./poller";
import type { Request } from "./request";

/** Keeps the numbers on the page up to date: those of the Tiles, the header and the monitors. */
export class WidgetFeed {
  readonly feed: Feed;
  readonly #tiles: Poller<WidgetValue[]>;
  readonly #header: Poller<HeaderValues>;
  readonly #monitors: Poller<Monitor>;
  readonly #readHeader: ReturnType<typeof headerReader>;

  constructor(
    kubeConfig: KubeConfig,
    request: (() => Request) | undefined,
    delays: Delays,
  ) {
    const changed = () => this.feed.schedule();
    this.#tiles = new Poller(changed, request, delays);
    this.#header = new Poller(changed, request, delays);
    this.#monitors = new Poller(changed, undefined, delays);
    this.#readHeader = headerReader(kubeConfig);
    this.feed = new Feed(
      (): WidgetsMessage => ({
        tiles: this.#tiles.states,
        header: this.#header.states,
        monitors: this.#monitors.states,
      }),
    );
  }

  /** Sets what to read. */
  update(header: DashboardSpec["header"], tiles: ResolvedTile[]): void {
    this.#tiles.update(widgetSources(tiles));
    this.#monitors.update(monitorSources(tiles));
    this.#header.update(this.#readHeader(header));
  }

  resume(): void {
    for (const poller of this.#pollers) poller.resume();
    this.feed.refresh();
  }

  pause(): void {
    for (const poller of this.#pollers) poller.pause();
  }

  get #pollers() {
    return [this.#tiles, this.#header, this.#monitors];
  }
}

function widgetSources(
  tiles: ResolvedTile[],
): Map<string, Source<WidgetValue[]>> {
  return new Map(
    tiles.flatMap(({ resource, widget }) =>
      widget ? [[tileId(resource), widget]] : [],
    ),
  );
}

function monitorSources(tiles: ResolvedTile[]): Map<string, Source<Monitor>> {
  return new Map(
    tiles.flatMap(({ resource }) => {
      const { monitor } = resource.spec;
      if (!monitor) return [];
      return [
        [
          tileId(resource),
          {
            fingerprint: JSON.stringify(monitor),
            read: () => checkAddress(monitor),
          },
        ],
      ];
    }),
  );
}
