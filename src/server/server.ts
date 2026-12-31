import type { AddressInfo } from "node:net";
import { type ServerType, serve } from "@hono/node-server";
import type { KubeConfig } from "@kubernetes/client-node";
import type { DashboardSpec } from "../crds/dashboard";
import { createApp } from "./app";
import { belongsTo, buildPage } from "./build-page";
import { ClusterWatch } from "./cluster-watch";
import type { Config } from "./config";
import { type Delays, usualDelays } from "./delays";
import { Feed } from "./feed";
import { StatusWriter } from "./status";
import { suggest } from "./suggestions";
import type { Request } from "./widgets/request";
import { WidgetFeed } from "./widgets/widget-feed";

export interface RunningServer {
  port: number;
  stop(): Promise<void>;
}

/** Watches the resources and serves the page built from them. */
export async function startServer(
  kubeConfig: KubeConfig,
  config: Config,
  /** Tests replace these. */
  {
    request,
    delays = usualDelays,
  }: {
    /** How widgets reach their apps. */
    request?: () => Request;
    delays?: Delays;
  } = {},
): Promise<RunningServer> {
  const changed = () => page.schedule();
  const cluster = new ClusterWatch(kubeConfig, config, changed, delays);
  const status = new StatusWriter(kubeConfig, changed, delays);
  const widgets = new WidgetFeed(kubeConfig, request, delays);
  let suggestionsUrl: string | undefined;

  const page = new Feed(() => {
    if (!cluster.ready) return undefined;
    const { dashboard, lostTiles } = cluster;
    const tiles = cluster.resolveTiles(dashboard);
    const header = dashboard?.spec.header;
    widgets.update(header, tiles);
    suggestionsUrl = findSuggestionsUrl(header);
    if (!dashboard) {
      status.update(undefined, lostTiles);
      return { dashboard: config.dashboard, page: null };
    }
    status.update(dashboard, [
      ...tiles,
      ...lostTiles.filter(({ resource }) => !belongsTo(resource, dashboard)),
    ]);
    return { dashboard: config.dashboard, page: buildPage(dashboard, tiles) };
  });

  const { fetch } = createApp(
    {
      page,
      widgets: widgets.feed,
      suggest: (words) => suggest(suggestionsUrl, words, request),
      onWatched: (watched) => (watched ? widgets.resume() : widgets.pause()),
    },
    "dist/web",
  );
  const server = serve({ fetch, port: config.port });
  await listening(server);

  return {
    port: (server.address() as AddressInfo).port,
    stop: () => {
      status.stop();
      cluster.stop();
      widgets.pause();
      return close(server);
    },
  };
}

function findSuggestionsUrl(
  header: DashboardSpec["header"],
): string | undefined {
  return header?.find(({ search }) => search?.suggestionsUrl)?.search
    ?.suggestionsUrl;
}

function listening(server: ServerType): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
}

function close(server: ServerType): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    // Open browsers hold their event stream, so close those rather than wait for them.
    if ("closeAllConnections" in server) server.closeAllConnections();
  });
}
