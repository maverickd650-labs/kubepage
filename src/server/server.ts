import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import type { KubeConfig, KubernetesObject } from "@kubernetes/client-node";
import { createApp } from "./app";
import { belongsTo, buildPage } from "./build-page";
import type { Config } from "./config";
import { kinds } from "./kinds";
import { PageFeed } from "./page-feed";
import { resolveTile } from "./resolve-tile";
import { type Kind, type Watched, watchResources } from "./resources";
import { StatusWriter } from "./status";

export interface RunningServer {
  port: number;
  stop(): Promise<void>;
}

/** Watches the resources and serves the page built from them. */
export async function startServer(kubeConfig: KubeConfig, config: Config): Promise<RunningServer> {
  const { dashboards, tiles, routes, pods } = kinds(kubeConfig);
  const changed = () => feed.schedule();
  const watch = <T extends KubernetesObject>(kind: Kind<T>, namespaces: string[]) =>
    combine(
      (namespaces.length ? namespaces : [undefined]).map((namespace) =>
        watchResources(kubeConfig, kind, namespace, changed),
      ),
    );

  const watched = {
    dashboards: watch(dashboards, [config.dashboard.namespace]),
    tiles: watch(tiles, config.tileNamespaces),
    routes: watch(routes, config.tileNamespaces),
    pods: watch(pods, config.tileNamespaces),
  };
  const status = new StatusWriter(kubeConfig, changed);

  const feed = new PageFeed(() => {
    // The page can do without routes and pods, but wait for a first answer so links don't flicker at startup.
    if (!watched.dashboards.read() || !watched.tiles.read()) return undefined;
    if (!watched.routes.tried() || !watched.pods.tried()) return undefined;

    const dashboard = watched.dashboards.list().find(({ metadata }) => metadata?.name === config.dashboard.name);
    if (!dashboard) return { dashboard: config.dashboard, page: null };
    const cluster = {
      routes: watched.routes.read() ? watched.routes.list() : undefined,
      pods: watched.pods.read() ? watched.pods.list() : undefined,
    };
    const own = watched.tiles
      .list()
      .filter((tile) => belongsTo(tile, dashboard))
      .map((tile) => resolveTile(tile, cluster));
    status.update(dashboard, own);
    return { dashboard: config.dashboard, page: buildPage(dashboard, own) };
  });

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
        status.stop();
        for (const source of Object.values(watched)) source.stop();
        server.close(() => resolve());
        // Open browsers hold their event stream, so close those rather than wait for them.
        if ("closeAllConnections" in server) server.closeAllConnections();
      }),
  };
}

function combine<T>(sources: Watched<T>[]): Watched<T> {
  return {
    list: () => sources.flatMap((source) => source.list()),
    read: () => sources.every((source) => source.read()),
    tried: () => sources.every((source) => source.tried()),
    stop: () => {
      for (const source of sources) source.stop();
    },
  };
}
