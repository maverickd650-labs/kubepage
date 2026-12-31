import type { KubeConfig, KubernetesObject } from "@kubernetes/client-node";
import { belongsTo, withoutDashboard } from "./build-page";
import type { Config } from "./config";
import type { Delays } from "./delays";
import {
  type DashboardResource,
  type HttpRoute,
  kinds,
  type Pod,
  type TileResource,
} from "./kinds";
import { Permission } from "./permission";
import { type ResolvedTile, resolveTile } from "./resolve-tile";
import { type Kind, type Watched, watchResources } from "./resources";
import { SecretStore } from "./secrets";
import {
  type ExternalSecretReader,
  externalSecretReader,
} from "./widgets/api-server";

/** Everything in the cluster that decides what is on the page. */
export class ClusterWatch {
  readonly #dashboards: Watched<DashboardResource>;
  readonly #allDashboards: Watched<DashboardResource>;
  readonly #tiles: Watched<TileResource>;
  readonly #routes: Watched<HttpRoute>;
  readonly #pods: Watched<Pod>;
  readonly #secrets: SecretStore;
  readonly #externalSecrets: Permission;
  readonly #listExternalSecrets: ExternalSecretReader;

  constructor(
    kubeConfig: KubeConfig,
    private readonly config: Config,
    onChange: () => void,
    delays: Delays,
  ) {
    const { dashboards, tiles, routes, pods } = kinds(kubeConfig);
    const watch = <T extends KubernetesObject>(
      kind: Kind<T>,
      namespaces: string[],
    ) =>
      combine(
        (namespaces.length ? namespaces : [undefined]).map((namespace) =>
          watchResources(kubeConfig, kind, { namespace, onChange, delays }),
        ),
      );

    this.#dashboards = watch(dashboards, [config.dashboard.namespace]);
    // Another kubepage may show these. Only for telling whether a Tile names one that exists, so the page never waits for it.
    this.#allDashboards = watch(dashboards, []);
    this.#tiles = watch(tiles, config.tileNamespaces);
    this.#routes = watch(routes, config.tileNamespaces);
    this.#pods = watch(pods, config.tileNamespaces);
    this.#secrets = new SecretStore(kubeConfig, onChange, delays);
    this.#externalSecrets = new Permission(
      kubeConfig,
      {
        group: "external-secrets.io",
        resource: "externalsecrets",
        verb: "list",
      },
      onChange,
      delays,
    );
    this.#listExternalSecrets = externalSecretReader(kubeConfig);
  }

  /** Whether enough has been read to build the page. */
  get ready(): boolean {
    // The page can do without routes and pods, but wait for a first answer so links don't flicker at startup.
    return (
      this.#dashboards.read() &&
      this.#tiles.read() &&
      this.#routes.tried() &&
      this.#pods.tried()
    );
  }

  /** The Dashboard this kubepage shows, if it exists. */
  get dashboard(): DashboardResource | undefined {
    return this.#dashboards
      .list()
      .find(({ metadata }) => metadata?.name === this.config.dashboard.name);
  }

  /** The Tiles that name a Dashboard that doesn't exist. */
  get lostTiles(): ResolvedTile[] {
    if (!this.#allDashboards.read()) return [];
    return withoutDashboard(this.#tiles.list(), this.#allDashboards.list());
  }

  /** Looks up what the Dashboard's Tiles refer to, and forgets the Secrets that none of them use any more. */
  resolveTiles(dashboard: DashboardResource | undefined): ResolvedTile[] {
    const cluster = {
      routes: listIfRead(this.#routes),
      routesRefused: this.#routes.refused(),
      pods: listIfRead(this.#pods),
      readSecret: this.#secrets.read,
      listExternalSecrets: this.#listExternalSecrets,
      mayListExternalSecrets: this.#externalSecrets.allowed,
    };
    const tiles = dashboard
      ? this.#tiles.list().filter((tile) => belongsTo(tile, dashboard))
      : [];
    const resolved = tiles.map((tile) => resolveTile(tile, cluster));
    this.#secrets.prune();
    this.#externalSecrets.prune();
    return resolved;
  }

  stop(): void {
    for (const source of [
      this.#dashboards,
      this.#allDashboards,
      this.#tiles,
      this.#routes,
      this.#pods,
      this.#secrets,
      this.#externalSecrets,
    ])
      source.stop();
  }
}

function listIfRead<T>(source: Watched<T>): T[] | undefined {
  return source.read() ? source.list() : undefined;
}

function combine<T>(sources: Watched<T>[]): Watched<T> {
  return {
    list: () => sources.flatMap((source) => source.list()),
    read: () => sources.every((source) => source.read()),
    tried: () => sources.every((source) => source.tried()),
    refused: () => sources.some((source) => source.refused()),
    stop: () => {
      for (const source of sources) source.stop();
    },
  };
}
