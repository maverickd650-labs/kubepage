import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import type { KubeConfig, KubernetesObject } from "@kubernetes/client-node";
import type {
  HeaderValues,
  Monitor,
  WidgetsMessage,
  WidgetValue,
} from "../shared/page";
import { createApp } from "./app";
import { belongsTo, buildPage, tileId, withoutDashboard } from "./build-page";
import type { Config } from "./config";
import { type Delays, usualDelays } from "./delays";
import { Feed } from "./feed";
import { kinds } from "./kinds";
import { Permission } from "./permission";
import { resolveTile } from "./resolve-tile";
import { type Kind, type Watched, watchResources } from "./resources";
import { SecretStore } from "./secrets";
import { StatusWriter } from "./status";
import { suggest } from "./suggestions";
import { externalSecretReader } from "./widgets/api-server";
import { headerReader } from "./widgets/header";
import { checkAddress } from "./widgets/monitor";
import { Poller } from "./widgets/poller";
import type { Request } from "./widgets/request";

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
  const { dashboards, tiles, routes, pods } = kinds(kubeConfig);
  const changed = () => page.schedule();
  const watch = <T extends KubernetesObject>(
    kind: Kind<T>,
    namespaces: string[],
  ) =>
    combine(
      (namespaces.length ? namespaces : [undefined]).map((namespace) =>
        watchResources(kubeConfig, kind, namespace, changed, delays),
      ),
    );

  const watched = {
    dashboards: watch(dashboards, [config.dashboard.namespace]),
    // Another kubepage may show these. Only for telling whether a Tile names one that exists, so the page never waits for it.
    allDashboards: watch(dashboards, []),
    tiles: watch(tiles, config.tileNamespaces),
    routes: watch(routes, config.tileNamespaces),
    pods: watch(pods, config.tileNamespaces),
  };
  const status = new StatusWriter(kubeConfig, changed, delays);

  const secrets = new SecretStore(kubeConfig, changed, delays);
  const externalSecrets = new Permission(
    kubeConfig,
    { group: "external-secrets.io", resource: "externalsecrets", verb: "list" },
    changed,
    delays,
  );
  const tilePoller = new Poller<WidgetValue[]>(
    () => widgets.schedule(),
    request,
    delays,
  );
  const headerPoller = new Poller<HeaderValues>(
    () => widgets.schedule(),
    request,
    delays,
  );
  const monitorPoller = new Poller<Monitor>(
    () => widgets.schedule(),
    undefined,
    delays,
  );
  const pollers = [tilePoller, headerPoller, monitorPoller];
  const widgets = new Feed(
    (): WidgetsMessage => ({
      tiles: tilePoller.states,
      header: headerPoller.states,
      monitors: monitorPoller.states,
    }),
  );
  const listExternalSecrets = externalSecretReader(kubeConfig);
  const readHeader = headerReader(kubeConfig);

  let suggestionsUrl: string | undefined;

  const page = new Feed(() => {
    // The page can do without routes and pods, but wait for a first answer so links don't flicker at startup.
    if (!watched.dashboards.read() || !watched.tiles.read()) return undefined;
    if (!watched.routes.tried() || !watched.pods.tried()) return undefined;

    const dashboard = watched.dashboards
      .list()
      .find(({ metadata }) => metadata?.name === config.dashboard.name);
    const lost = watched.allDashboards.read()
      ? withoutDashboard(watched.tiles.list(), watched.allDashboards.list())
      : [];
    if (!dashboard) {
      for (const poller of pollers) poller.update(new Map());
      secrets.prune();
      externalSecrets.prune();
      suggestionsUrl = undefined;
      status.update(undefined, lost);
      return { dashboard: config.dashboard, page: null };
    }
    const cluster = {
      routes: watched.routes.read() ? watched.routes.list() : undefined,
      pods: watched.pods.read() ? watched.pods.list() : undefined,
      readSecret: secrets.read,
      listExternalSecrets,
      mayListExternalSecrets: externalSecrets.allowed,
    };
    const own = watched.tiles
      .list()
      .filter((tile) => belongsTo(tile, dashboard))
      .map((tile) => resolveTile(tile, cluster));
    secrets.prune();
    externalSecrets.prune();
    tilePoller.update(
      new Map(
        own.flatMap(({ resource, widget }) =>
          widget ? [[tileId(resource), widget]] : [],
        ),
      ),
    );
    monitorPoller.update(
      new Map(
        own.flatMap(({ resource }) => {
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
      ),
    );
    suggestionsUrl = dashboard.spec.header?.find(
      ({ search }) => search?.suggestionsUrl,
    )?.search?.suggestionsUrl;
    headerPoller.update(readHeader(dashboard.spec.header));
    status.update(dashboard, [
      ...own,
      ...lost.filter(({ resource }) => !belongsTo(resource, dashboard)),
    ]);
    return { dashboard: config.dashboard, page: buildPage(dashboard, own) };
  });

  const { fetch } = createApp(
    {
      page,
      widgets,
      suggest: (words) => suggest(suggestionsUrl, words, request),
      onWatched: (watched) => {
        for (const poller of pollers)
          watched ? poller.resume() : poller.pause();
        if (watched) widgets.refresh();
      },
    },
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
        externalSecrets.stop();
        for (const poller of pollers) poller.pause();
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
