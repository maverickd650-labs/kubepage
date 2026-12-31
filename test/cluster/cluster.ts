import { setTimeout as sleep } from "node:timers/promises";
import {
  CustomObjectsApi,
  type KubernetesListObject,
} from "@kubernetes/client-node";
import { expect, onTestFinished, test } from "vitest";
import { type Delays, usualDelays } from "../../src/server/delays";
import type { TileResource } from "../../src/server/kinds";
import { type RunningServer, startServer } from "../../src/server/server";
import type { PageMessage } from "../../src/shared/page";
import { ApiServer, binaries, retry } from "../api-server";
import { textOf } from "../text-of";

if (!binaries && process.env.CI)
  throw new Error("The cluster tests must not be skipped in CI");

/** A test that needs a real API server, so it is skipped where there is none. */
export const it = test.skipIf(!binaries);

const apiVersion = "kubepage.maverickd650.dev/v1alpha1";
export const dashboard = (spec: object, name = "home") => ({
  apiVersion,
  kind: "Dashboard",
  metadata: { name, namespace: "default" },
  spec,
});
export const tile = (name: string, spec: object, namespace = "default") => ({
  apiVersion,
  kind: "Tile",
  metadata: { name, namespace },
  spec,
});

export const rbac = "rbac.authorization.k8s.io/v1";
export const user = {
  kind: "User",
  name: "kubepage",
  apiGroup: "rbac.authorization.k8s.io",
};
// The permissions that the README lists, with a single Secret.
const permissions = [
  {
    apiVersion: rbac,
    kind: "ClusterRole",
    metadata: { name: "kubepage" },
    rules: [
      {
        apiGroups: ["kubepage.maverickd650.dev"],
        resources: ["dashboards", "tiles"],
        verbs: ["list", "watch"],
      },
      {
        apiGroups: ["kubepage.maverickd650.dev"],
        resources: ["dashboards/status", "tiles/status"],
        verbs: ["patch"],
      },
      {
        apiGroups: ["gateway.networking.k8s.io"],
        resources: ["httproutes"],
        verbs: ["list", "watch"],
      },
      { apiGroups: [""], resources: ["pods"], verbs: ["list", "watch"] },
      {
        apiGroups: ["", "metrics.k8s.io", "longhorn.io"],
        resources: ["nodes"],
        verbs: ["list"],
      },
    ],
  },
  {
    apiVersion: rbac,
    kind: "ClusterRoleBinding",
    metadata: { name: "kubepage" },
    roleRef: {
      apiGroup: "rbac.authorization.k8s.io",
      kind: "ClusterRole",
      name: "kubepage",
    },
    subjects: [user],
  },
  {
    apiVersion: rbac,
    kind: "Role",
    metadata: { name: "kubepage", namespace: "default" },
    rules: [
      {
        apiGroups: [""],
        resources: ["secrets"],
        resourceNames: ["keys"],
        verbs: ["get"],
      },
    ],
  },
  {
    apiVersion: rbac,
    kind: "RoleBinding",
    metadata: { name: "kubepage", namespace: "default" },
    roleRef: {
      apiGroup: "rbac.authorization.k8s.io",
      kind: "Role",
      name: "kubepage",
    },
    subjects: [user],
  },
];

// The same waits in the same proportions, only shorter. The unit tests run with the usual ones.
const delays = Object.fromEntries(
  Object.entries(usualDelays).map(([name, delay]) => [name, delay / 20]),
) as unknown as Delays;
/** Long enough for a status that is wrong to be written again, several times over. */
export const statusesSettle = () => sleep(delays.statusWrite * 5);

const startKubepage = (api: ApiServer, tileNamespaces: string[] = []) =>
  startServer(
    api.limitedKubeConfig,
    {
      port: 0,
      dashboard: { namespace: "default", name: "home" },
      tileNamespaces,
    },
    { delays },
  );

/** What a Tile's status says. `href` is left out where there is none. */
interface TileStatus {
  ready: string;
  reason: string;
  href?: string;
}

export const shown = { ready: "True", reason: "Shown" };
export const wrong = (reason: string) => ({ ready: "False", reason });

/** A real API server, and a kubepage that reads from it with the permissions in the README. */
export class Cluster {
  private constructor(
    readonly api: ApiServer,
    private readonly server: RunningServer,
  ) {}

  static async start(): Promise<Cluster> {
    const api = await ApiServer.start();
    try {
      await api.apply({ apiVersion: "v1", kind: "List", items: permissions });
      return new Cluster(api, await startKubepage(api));
    } catch (error) {
      await api.stop();
      throw error;
    }
  }

  async stop(): Promise<void> {
    await this.server.stop();
    await this.api.stop();
  }

  get url(): string {
    return `http://127.0.0.1:${this.server.port}`;
  }

  /** Another kubepage on the same API server, until the test ends. Returns its address. */
  async startReplica(tileNamespaces: string[] = []): Promise<string> {
    const replica = await startKubepage(this.api, tileNamespaces);
    onTestFinished(() => replica.stop());
    return `http://127.0.0.1:${replica.port}`;
  }

  async page(): Promise<PageMessage["page"]> {
    const response = await fetch(`${this.url}/api/page`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return ((await response.json()) as PageMessage).page;
  }

  async tiles() {
    return (await this.page())?.groups.flatMap(({ tiles }) => tiles);
  }

  async tileNames() {
    return (await this.tiles())?.map(({ name }) => name);
  }

  async tileStatus(name: string, namespace = "default") {
    const { status } = (await this.api.kubeConfig
      .makeApiClient(CustomObjectsApi)
      .getNamespacedCustomObject({
        group: "kubepage.maverickd650.dev",
        version: "v1alpha1",
        namespace,
        plural: "tiles",
        name,
      })) as TileResource;
    const condition = status?.conditions?.[0];
    return {
      ready: condition?.status,
      reason: condition?.reason,
      href: status?.href,
    };
  }

  /** Waits until the Tile has this status. */
  async tileBecomes(
    name: string,
    status: TileStatus,
    { namespace = "default", seconds = 30 } = {},
  ): Promise<void> {
    await retry(
      async () =>
        expect(await this.tileStatus(name, namespace)).toEqual(status),
      seconds,
    );
  }

  /** Listens the way an open browser does, until the test ends. Returns a function that gives all received so far. */
  async listen(): Promise<() => string> {
    const abort = new AbortController();
    onTestFinished(() => abort.abort());
    const response = await fetch(`${this.url}/api/events`, {
      signal: abort.signal,
    });
    let received = "";
    void textOf(response)
      .pipeTo(
        new WritableStream({
          write: (chunk) => {
            received += chunk;
          },
        }),
      )
      .catch(() => {});
    return () => received;
  }

  /** Fails if kubepage still writes to Tiles whose statuses are all right. */
  async expectNoMoreWrites(): Promise<void> {
    await retry(() => this.tileVersions());
    // Replicas can write the same status at the same time. Let the last of those arrive.
    await sleep(1_000);
    const settled = await this.tileVersions();
    await statusesSettle();
    expect(await this.tileVersions()).toEqual(settled);
  }

  /** The version of every Tile. Fails while one has a status that is older than its spec. */
  private async tileVersions() {
    const { items } = (await this.api.kubeConfig
      .makeApiClient(CustomObjectsApi)
      .listClusterCustomObject({
        group: "kubepage.maverickd650.dev",
        version: "v1alpha1",
        plural: "tiles",
      })) as KubernetesListObject<TileResource>;
    expect(
      items.every(
        ({ metadata, status }) =>
          status?.observedGeneration === metadata?.generation,
      ),
    ).toBe(true);
    return items.map(({ metadata }) => metadata?.resourceVersion);
  }
}
