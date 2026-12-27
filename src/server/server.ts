import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import type { KubeConfig } from "@kubernetes/client-node";
import { createApp } from "./app";
import { type DashboardResource, type TileResource, buildPage } from "./build-page";
import type { Config } from "./config";
import { PageFeed } from "./page-feed";
import { watchResources } from "./resources";

export interface RunningServer {
  port: number;
  stop(): Promise<void>;
}

/** Watches the resources and serves the page built from them. */
export async function startServer(kubeConfig: KubeConfig, config: Config): Promise<RunningServer> {
  const feed = new PageFeed(() => {
    if (!dashboards.synced() || !tiles.every((source) => source.synced())) return undefined;
    const dashboard = dashboards.list().find(({ metadata }) => metadata?.name === config.dashboard.name);
    return {
      dashboard: config.dashboard,
      page: dashboard ? buildPage(dashboard, tiles.flatMap((source) => source.list())) : null,
    };
  });
  const changed = () => feed.schedule();

  const dashboards = watchResources<DashboardResource>(kubeConfig, "dashboards", config.dashboard.namespace, changed);
  const tiles = (config.tileNamespaces.length ? config.tileNamespaces : [undefined]).map((namespace) =>
    watchResources<TileResource>(kubeConfig, "tiles", namespace, changed),
  );

  const { fetch } = createApp(feed, "dist/web");
  const server = serve({ fetch, port: config.port });
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  return {
    port: (server.address() as AddressInfo).port,
    stop: () =>
      new Promise((resolve) => {
        dashboards.stop();
        for (const source of tiles) source.stop();
        server.close(() => resolve());
        // Open browsers hold their event stream, so close those rather than wait for them.
        if ("closeAllConnections" in server) server.closeAllConnections();
      }),
  };
}
