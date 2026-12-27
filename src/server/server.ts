import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import type { KubeConfig, KubernetesObject } from "@kubernetes/client-node";
import { createApp } from "./app";
import { belongsTo, buildPage, tileId } from "./build-page";
import type { Config } from "./config";
import { kinds } from "./kinds";
import { Feed } from "./feed";
import { resolveTile } from "./resolve-tile";
import { type Kind, type Watched, watchResources } from "./resources";
import { SecretStore } from "./secrets";
import { StatusWriter } from "./status";
import { WidgetPoller } from "./widgets/poller";
import type { Request } from "./widgets/request";

export interface RunningServer {
  port: number;
  stop(): Promise<void>;
}

/** Watches the resources and serves the page built from them. */
export async function startServer(
  kubeConfig: KubeConfig,
  config: Config,
  /** How widgets reach their apps. Tests replace it. */
  request?: () => Request,
): Promise<RunningServer> {
  const { dashboards, tiles, routes, pods } = kinds(kubeConfig);
  const changed = () => page.schedule();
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

  const secrets = new SecretStore(kubeConfig, changed);
  const poller = new WidgetPoller(() => widgets.schedule(), request);
  const widgets = new Feed(() => poller.states);

  const page = new Feed(() => {
    // The page can do without routes and pods, but wait for a first answer so links don't flicker at startup.
    if (!watched.dashboards.read() || !watched.tiles.read()) return undefined;
    if (!watched.routes.tried() || !watched.pods.tried()) return undefined;

    const dashboard = watched.dashboards.list().find(({ metadata }) => metadata?.name === config.dashboard.name);
    if (!dashboard) {
      poller.update(new Map());
      return { dashboard: config.dashboard, page: null };
    }
    const cluster = {
      routes: watched.routes.read() ? watched.routes.list() : undefined,
      pods: watched.pods.read() ? watched.pods.list() : undefined,
      readSecret: secrets.read,
    };
    const own = watched.tiles
      .list()
      .filter((tile) => belongsTo(tile, dashboard))
      .map((tile) => resolveTile(tile, cluster));
    secrets.prune();
    poller.update(new Map(own.flatMap(({ resource, widget }) => (widget ? [[tileId(resource), widget]] : []))));
    status.update(dashboard, own);
    return { dashboard: config.dashboard, page: buildPage(dashboard, own) };
  });

  const { fetch } = createApp(
    { page, widgets, onWatched: (watched) => (watched ? poller.resume() : poller.pause()) },
    "dist/web",
  );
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
        secrets.stop();
        poller.pause();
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
