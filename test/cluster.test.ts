import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import {
  CustomObjectsApi,
  type KubernetesListObject,
} from "@kubernetes/client-node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Delays, usualDelays } from "../src/server/delays";
import type { TileResource } from "../src/server/kinds";
import { type RunningServer, startServer } from "../src/server/server";
import type { PageMessage } from "../src/shared/page";
import { ApiServer, binaries, retry } from "./api-server";
import { startMockApps } from "./mock-apps";
import { textOf } from "./text-of";

const apiVersion = "kubepage.maverickd650.dev/v1alpha1";
const dashboard = (spec: object, name = "home") => ({
  apiVersion,
  kind: "Dashboard",
  metadata: { name, namespace: "default" },
  spec,
});
const tile = (name: string, spec: object, namespace = "default") => ({
  apiVersion,
  kind: "Tile",
  metadata: { name, namespace },
  spec,
});

const rbac = "rbac.authorization.k8s.io/v1";
const user = {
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
const statusesSettle = () => sleep(delays.statusWrite * 5);

if (!binaries && process.env.CI)
  throw new Error("The cluster tests must not be skipped in CI");

describe.skipIf(!binaries)("with a real API server", () => {
  let api: ApiServer;
  let server: RunningServer;

  beforeAll(async () => {
    api = await ApiServer.start();
    await api.apply({ apiVersion: "v1", kind: "List", items: permissions });
    server = await startServer(
      api.limitedKubeConfig,
      {
        port: 0,
        dashboard: { namespace: "default", name: "home" },
        tileNamespaces: [],
      },
      { delays },
    );
  }, 60_000);
  afterAll(async () => {
    await server?.stop();
    await api?.stop();
  });

  const read = async () => {
    const response = await fetch(`http://127.0.0.1:${server.port}/api/page`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as PageMessage;
  };
  const tileStatus = async (name: string, namespace = "default") => {
    const { status } = (await api.kubeConfig
      .makeApiClient(CustomObjectsApi)
      .getNamespacedCustomObject({
        group: "kubepage.maverickd650.dev",
        version: "v1alpha1",
        namespace,
        plural: "tiles",
        name,
      })) as TileResource;
    return [
      status?.conditions?.[0]?.status,
      status?.conditions?.[0]?.reason,
      status?.href,
    ];
  };
  const tileNames = async () =>
    (await read()).page?.groups.flatMap(({ tiles }) =>
      tiles.map(({ name }) => name),
    );

  describe("the resource definitions", () => {
    it.each([
      [
        "an unknown field",
        tile("bad", { group: "A", descripton: "x" }),
        "descripton",
      ],
      [
        "a missing group",
        tile("bad", { href: "https://example.com" }),
        "spec.group",
      ],
      [
        "both href and routeRef",
        tile("bad", {
          group: "A",
          href: "https://example.com",
          routeRef: { name: "a" },
        }),
        "set href or routeRef, not both",
      ],
      [
        "a link that is not http",
        tile("bad", { group: "A", href: "javascript:alert(1)" }),
        "spec.href",
      ],
      [
        "an unknown app",
        tile("bad", { group: "A", widget: { mealy: {} } }),
        "mealy",
      ],
      [
        "two apps in one widget",
        tile("bad", {
          group: "A",
          widget: {
            stash: { url: "http://a" },
            prometheus: { url: "http://b" },
          },
        }),
        "spec.widget",
      ],
      [
        "an app without its key",
        tile("bad", { group: "A", widget: { mealie: { url: "http://a" } } }),
        "apiKeySecretRef",
      ],
      [
        "a key written in the Tile",
        tile("bad", {
          group: "A",
          widget: { mealie: { url: "http://a", apiKey: "x" } },
        }),
        "apiKey",
      ],
      ["an unknown colour", dashboard({ color: "slat" }, "bad"), "spec.color"],
      [
        "two widgets in one entry",
        dashboard({ header: [{ search: {}, datetime: {} }] }, "bad"),
        "spec.header[0]",
      ],
      [
        "weather without a place",
        dashboard({ header: [{ weather: { latitude: 1 } }] }, "bad"),
        "longitude",
      ],
      [
        "a place that is not on Earth",
        dashboard(
          { header: [{ weather: { latitude: 91, longitude: 0 } }] },
          "bad",
        ),
        "latitude",
      ],
      [
        "an unknown widget",
        dashboard({ header: [{ serch: {} }] }, "bad"),
        "serch",
      ],
      [
        "custom search without an address",
        dashboard({ header: [{ search: { provider: "custom" } }] }, "bad"),
        "set url when provider is custom",
      ],
      [
        "a group inside one that is not there",
        dashboard({ groups: [{ name: "A", parent: "B" }] }, "bad"),
        "parent must be another group",
      ],
      [
        "groups three deep",
        dashboard(
          {
            groups: [
              { name: "A" },
              { name: "B", parent: "A" },
              { name: "C", parent: "B" },
            ],
          },
          "bad",
        ),
        "parent must be another group",
      ],
      [
        "a group inside itself",
        dashboard({ groups: [{ name: "A", parent: "A" }] }, "bad"),
        "parent must be another group",
      ],
      [
        "a background that is more than there",
        dashboard(
          { background: { image: "https://a/b.jpg", opacity: 140 } },
          "bad",
        ),
        "opacity",
      ],
      [
        "TrueNAS without encryption",
        tile("bad", {
          group: "A",
          widget: {
            truenas: {
              url: "http://nas",
              apiKeySecretRef: { name: "a", key: "b" },
            },
          },
        }),
        "url",
      ],
      [
        "a namespace that can't exist",
        tile("bad", {
          group: "A",
          widget: {
            mealie: {
              url: "http://a",
              apiKeySecretRef: { name: "a", key: "b", namespace: "A/b" },
            },
          },
        }),
        "namespace",
      ],
      [
        "a status code that does not exist",
        tile("bad", {
          group: "A",
          monitor: { url: "http://a", upCodes: [42] },
        }),
        "upCodes",
      ],
      [
        "a range that is not one",
        tile("bad", {
          group: "A",
          monitor: { url: "http://a", upCodes: ["2xx"] },
        }),
        "upCodes",
      ],
      [
        "a range that ends before it starts",
        tile("bad", {
          group: "A",
          monitor: { url: "http://a", upCodes: [404, "299-200"] },
        }),
        "a range starts with its lowest code",
      ],
      [
        "an unknown Stash number",
        tile("bad", {
          group: "A",
          widget: { stash: { url: "http://a", show: ["scense"] } },
        }),
        "show",
      ],
      [
        "a Secret name that is a path",
        tile("bad", {
          group: "A",
          widget: {
            mealie: {
              url: "http://a",
              apiKeySecretRef: { name: "..", key: "key" },
            },
          },
        }),
        "apiKeySecretRef.name",
      ],
      [
        "the same group twice",
        dashboard({ groups: [{ name: "A" }, { name: "A" }] }, "bad"),
        "duplicate",
      ],
    ])("reject %s", async (_, resource, message) => {
      await expect(api.apply(resource)).rejects.toThrow(message);
    });
  });

  it("shows, changes and removes tiles without a restart", async () => {
    await retry(async () => expect((await read()).page).toBeNull());

    await api.applyFile("config/examples/home.yaml");
    await api.applyFile("config/examples/tiles.yaml");
    await retry(async () =>
      expect(
        (await read()).page?.groups.map(({ name, tiles }) => [
          name,
          tiles.length,
        ]),
      ).toEqual([
        ["Media", 3],
        ["Home", 3],
        ["Observability", 2],
      ]),
    );

    await api.apply(
      tile("plex", {
        group: "Media",
        name: "Cinema",
        href: "https://plex.example.com",
      }),
    );
    await retry(async () => expect(await tileNames()).toContain("Cinema"));

    await api.delete(tile("plex", {}));
    await retry(async () => expect(await tileNames()).not.toContain("Cinema"));
  });

  it("says so when a tile names a Dashboard that is in no namespace", async () => {
    await api.apply(tile("lost", { group: "Home" }));
    await retry(async () =>
      expect(await tileStatus("lost")).toEqual(["True", "Shown", undefined]),
    );
    await api.apply(tile("lost", { group: "Home", dashboard: "hoem" }));
    await retry(async () =>
      expect(await tileStatus("lost")).toEqual([
        "False",
        "DashboardNotFound",
        undefined,
      ]),
    );

    // Not this server's to judge once the Dashboard exists somewhere.
    await api.apply({
      ...dashboard({}, "elsewhere"),
      metadata: { name: "elsewhere", namespace: "kube-system" },
    });
    await api.apply(tile("lost", { group: "Home", dashboard: "elsewhere" }));
    await statusesSettle();
    expect(await tileStatus("lost")).toEqual([
      "False",
      "DashboardNotFound",
      undefined,
    ]);

    await api.apply(tile("lost", { group: "Home" }));
    await retry(async () =>
      expect(await tileStatus("lost")).toEqual(["True", "Shown", undefined]),
    );
  }, 60_000);

  it("pushes a change to an open browser", async () => {
    const abort = new AbortController();
    const response = await fetch(`http://127.0.0.1:${server.port}/api/events`, {
      signal: abort.signal,
    });
    const reader = textOf(response).getReader();
    // The version comes first, if the web page has been built.
    let first = "";
    while (!first.includes("event: page")) first += (await reader.read()).value;
    await api.apply(
      tile("pushed", { group: "Home", name: "Pushed" }, "kube-system"),
    );
    expect((await reader.read()).value).toContain('"kube-system/pushed"');
    abort.abort();
  });

  it("takes links from HTTPRoutes and reports what is wrong", async () => {
    const link = async (name: string) =>
      (await read()).page?.groups
        .flatMap(({ tiles }) => tiles)
        .find((tile) => tile.name === name)?.href;
    const route = (name: string, hostnames?: string[]) => ({
      apiVersion: "gateway.networking.k8s.io/v1",
      kind: "HTTPRoute",
      metadata: { name, namespace: "default" },
      spec: { hostnames },
    });

    // The Gateway API is not installed yet. The page still works.
    await api.apply(
      tile("routed", {
        group: "Home",
        routeRef: { name: "app", path: "/web" },
      }),
    );
    await retry(async () =>
      expect(await tileStatus("routed")).toEqual([
        "False",
        "RoutesUnavailable",
        undefined,
      ]),
    );
    expect(await tileNames()).toContain("routed");

    await api.applyFile("test/fixtures/httproute-crd.yaml");
    await retry(
      async () =>
        expect(await tileStatus("routed")).toEqual([
          "False",
          "RouteNotFound",
          undefined,
        ]),
      60,
    );

    await api.apply(route("app", ["*.example.com", "app.example.com"]));
    await retry(async () =>
      expect(await tileStatus("routed")).toEqual([
        "True",
        "Shown",
        "https://app.example.com/web",
      ]),
    );
    expect(await link("routed")).toBe("https://app.example.com/web");

    await api.apply(route("app", ["new.example.com"]));
    await retry(async () =>
      expect(await link("routed")).toBe("https://new.example.com/web"),
    );

    await api.delete(route("app"));
    await retry(async () =>
      expect(await tileStatus("routed")).toEqual([
        "False",
        "RouteNotFound",
        undefined,
      ]),
    );
  }, 90_000);

  it("shows whether an app's pods are ready", async () => {
    const pod = {
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "app-0", namespace: "default", labels: { app: "app" } },
    };
    const pods = async () =>
      (await read()).page?.groups
        .flatMap(({ tiles }) => tiles)
        .find(({ name }) => name === "pods")?.pods;

    await api.apply(tile("pods", { group: "Home", podLabels: { app: "app" } }));
    await retry(async () => expect(await pods()).toBe("not found"));
    await api.apply({
      ...pod,
      spec: { containers: [{ name: "app", image: "app" }] },
    });
    await retry(async () => expect(await pods()).toBe("down"));
    await api.applyStatus({
      ...pod,
      status: {
        phase: "Running",
        conditions: [{ type: "Ready", status: "True" }],
      },
    });
    await retry(async () => expect(await pods()).toBe("running"));
  });

  it("shows an app's numbers with a key from a Secret, without giving the key away", async () => {
    const mock = await startMockApps();
    const abort = new AbortController();
    const secret = (data: Record<string, string>) => ({
      apiVersion: "v1",
      kind: "Secret",
      metadata: { name: "keys", namespace: "default" },
      stringData: data,
    });
    const widget = (ref: object) => ({
      mealie: {
        url: `${mock.url}/mealie`,
        apiKeySecretRef: { name: "keys", key: "token", ...ref },
      },
    });
    let received = "";
    try {
      const response = await fetch(
        `http://127.0.0.1:${server.port}/api/events`,
        { signal: abort.signal },
      );
      void textOf(response)
        .pipeTo(
          new WritableStream({
            write: (chunk) => {
              received += chunk;
            },
          }),
        )
        .catch(() => {});

      await api.apply(tile("numbers", { group: "Home", widget: widget({}) }));
      await api.apply(
        tile("site", {
          group: "Home",
          monitor: {
            url: `http://127.0.0.1:${server.port}/api/page`,
            upCodes: ["200-299", 304],
          },
        }),
      );
      await retry(async () =>
        expect(received).toMatch(
          /"default\/site":\{"values":\{"up":true,"milliseconds":\d+\}\}/,
        ),
      );
      await retry(async () =>
        expect(await tileStatus("numbers")).toEqual([
          "False",
          "SecretNotFound",
          undefined,
        ]),
      );
      await retry(async () =>
        expect(received).toContain('"default/numbers":{"error":"Not set up'),
      );

      // It looks again by itself, so the Secret may come after the Tile.
      await api.apply(secret({ token: "mealie-key" }));
      await retry(async () =>
        expect(await tileStatus("numbers")).toEqual([
          "True",
          "Shown",
          undefined,
        ]),
      );
      await retry(async () =>
        expect(received).toContain(
          '"default/numbers":{"values":[412,2,18,64]}',
        ),
      );
      expect(received).toContain(
        '"labels":["Recipes","Users","Categories","Tags"]',
      );
      expect(received).not.toContain("mealie-key");

      // A Tile elsewhere can use the same Secret, but none that kubepage was not given.
      const elsewhere = {
        group: "Home",
        widget: widget({ namespace: "default" }),
      };
      await api.apply(tile("numbers", elsewhere, "kube-system"));
      await retry(async () =>
        expect(received).toContain(
          '"kube-system/numbers":{"values":[412,2,18,64]}',
        ),
      );
      const forbidden = ["False", "SecretForbidden", undefined];
      await api.apply(
        tile(
          "other-namespace",
          { group: "Home", widget: widget({}) },
          "kube-system",
        ),
      );
      await retry(async () =>
        expect(await tileStatus("other-namespace", "kube-system")).toEqual(
          forbidden,
        ),
      );
      await api.apply(
        tile("other-name", {
          group: "Home",
          widget: widget({ name: "other" }),
        }),
      );
      await retry(async () =>
        expect(await tileStatus("other-name")).toEqual(forbidden),
      );
    } finally {
      abort.abort();
      mock.server.close();
    }
  }, 60_000);

  it("shows the use of the cluster and of Longhorn", async () => {
    const abort = new AbortController();
    const header = [{ cluster: { nodes: true } }, { longhorn: {} }];
    const node = {
      apiVersion: "v1",
      kind: "Node",
      metadata: { name: "node-1" },
    };
    let received = "";
    try {
      const response = await fetch(
        `http://127.0.0.1:${server.port}/api/events`,
        { signal: abort.signal },
      );
      void textOf(response)
        .pipeTo(
          new WritableStream({
            write: (chunk) => {
              received += chunk;
            },
          }),
        )
        .catch(() => {});

      // Neither metrics-server nor Longhorn is there yet.
      await api.apply(dashboard({ header }));
      await retry(async () =>
        expect(received).toContain(
          '"0":{"error":"metrics-server is not installed"},"1":{"error":"Longhorn is not installed"}',
        ),
      );

      await api.applyFile("test/fixtures/cluster-usage-crds.yaml");
      await api.apply(node);
      await api.applyStatus({
        ...node,
        status: { capacity: { cpu: "8", memory: "32Gi" } },
      });
      await api.apply({
        apiVersion: "v1",
        kind: "Namespace",
        metadata: { name: "longhorn-system" },
      });
      await retry(() =>
        api.apply({
          apiVersion: "metrics.k8s.io/v1beta1",
          kind: "NodeMetrics",
          metadata: { name: "node-1" },
          usage: { cpu: "2", memory: "8Gi" },
        }),
      );
      await retry(() =>
        api.apply({
          apiVersion: "longhorn.io/v1beta2",
          kind: "Node",
          metadata: { name: "node-1", namespace: "longhorn-system" },
          status: {
            diskStatus: {
              disk: { storageAvailable: 600, storageMaximum: 1000 },
            },
          },
        }),
      );
      const amounts =
        '"used":{"cpu":2,"memory":8589934592},"total":{"cpu":8,"memory":34359738368}';
      await retry(async () => {
        expect(received).toContain(
          `{"usage":[{"name":"cluster",${amounts}},{"name":"node-1",${amounts}}]}`,
        );
        expect(received).toContain(
          '{"disks":[{"name":"longhorn","free":600,"total":1000}]}',
        );
      }, 45);
    } finally {
      abort.abort();
    }
  }, 90_000);

  it("counts the ExternalSecrets of one ClusterSecretStore, once it may list them", async () => {
    const abort = new AbortController();
    const externalSecret = (
      name: string,
      store: object,
      ready?: string,
      namespace = "default",
    ) => ({
      apiVersion: "external-secrets.io/v1",
      kind: "ExternalSecret",
      metadata: { name, namespace },
      spec: { secretStoreRef: store },
      ...(ready && {
        status: { conditions: [{ type: "Ready", status: ready }] },
      }),
    });
    const vault = { kind: "ClusterSecretStore", name: "vault" };
    const allowed = {
      apiVersion: rbac,
      kind: "ClusterRole",
      metadata: { name: "kubepage-external-secrets" },
      rules: [
        {
          apiGroups: ["external-secrets.io"],
          resources: ["externalsecrets"],
          verbs: ["list"],
        },
      ],
    };
    let received = "";
    try {
      await api.applyFile("test/fixtures/external-secret-crd.yaml");
      for (const resource of [
        externalSecret("synced", vault, "True"),
        externalSecret("failing", vault, "False", "kube-system"),
        externalSecret("new", vault),
        externalSecret("other", { ...vault, name: "other" }, "True"),
        // A store of the same name that belongs to a namespace.
        externalSecret("own", { ...vault, kind: "SecretStore" }, "True"),
        externalSecret("entries", {}, "True"),
      ]) {
        const { status, ...rest } = resource;
        await retry(() => api.apply(rest));
        if (status) await api.applyStatus(resource);
      }
      await api.apply(dashboard({}));
      await api.apply(
        tile("vault", {
          group: "Home",
          widget: { externalSecrets: { clusterSecretStore: "vault" } },
        }),
      );
      const response = await fetch(
        `http://127.0.0.1:${server.port}/api/events`,
        { signal: abort.signal },
      );
      void textOf(response)
        .pipeTo(
          new WritableStream({
            write: (chunk) => {
              received += chunk;
            },
          }),
        )
        .catch(() => {});
      await retry(async () =>
        expect(await tileStatus("vault")).toEqual([
          "False",
          "ExternalSecretsForbidden",
          undefined,
        ]),
      );
      await retry(async () =>
        expect(received).toContain('"default/vault":{"error":"Not set up'),
      );

      await api.apply(allowed);
      await api.apply({
        apiVersion: rbac,
        kind: "ClusterRoleBinding",
        metadata: { name: "kubepage-external-secrets" },
        roleRef: {
          apiGroup: "rbac.authorization.k8s.io",
          kind: "ClusterRole",
          name: "kubepage-external-secrets",
        },
        subjects: [user],
      });
      await retry(
        async () =>
          expect(received).toContain('"default/vault":{"values":[3,1,1,null]}'),
        45,
      );
      await retry(async () =>
        expect(await tileStatus("vault")).toEqual(["True", "Shown", undefined]),
      );
    } finally {
      abort.abort();
    }
  }, 90_000);

  it("another replica shows the same page, and one with fewer namespaces shows only their tiles", async () => {
    const mock = createServer((_, response) =>
      response.end('["k",["kubectl"]]'),
    ).listen(0, "127.0.0.1");
    await once(mock, "listening");
    const start = (tileNamespaces: string[]) =>
      startServer(
        api.limitedKubeConfig,
        {
          port: 0,
          dashboard: { namespace: "default", name: "home" },
          tileNamespaces,
        },
        { delays },
      );
    const others = await Promise.all([
      start([]),
      start(["default"]),
      start(["default", "kube-system"]),
    ]);
    const get = async (port: number, path = "/api/page") =>
      await (await fetch(`http://127.0.0.1:${port}${path}`)).text();
    try {
      const suggestionsUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}/?q=`;
      await api.apply(dashboard({ header: [{ search: { suggestionsUrl } }] }));
      await api.apply(tile("near", { group: "Home" }));
      await api.apply(tile("far", { group: "Home" }, "kube-system"));
      await retry(async () => {
        const [replica, near, both] = await Promise.all(
          others.map(({ port }) => get(port)),
        );
        const page = await get(server.port);
        expect(page).toContain('"kube-system/far"');
        expect(page).toContain('"search"');
        expect(replica).toBe(page);
        expect(both).toBe(page);
        expect(near).toContain('"default/near"');
        expect(near).not.toContain('"kube-system/');
      });
      expect(await get(server.port, "/api/suggestions?q=k")).toBe(
        '["kubectl"]',
      );
    } finally {
      await Promise.all(others.map((other) => other.stop()));
      mock.close();
    }
  }, 60_000);

  it("stops writing once every status is right", async () => {
    const custom = api.kubeConfig.makeApiClient(CustomObjectsApi);
    const versions = async () => {
      const { items } = (await custom.listClusterCustomObject({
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
    };
    await retry(versions);
    // The replicas of the test before can write the same status at the same time. Let the last of those arrive.
    await sleep(1_000);
    const settled = await versions();
    await statusesSettle();
    expect(await versions()).toEqual(settled);
  }, 60_000);

  it("keeps serving through an API server outage and catches up afterwards", async () => {
    const before = await tileNames();
    await api.outage(async () => {
      await sleep(1_500);
      expect(await tileNames()).toEqual(before);
    });
    await retry(() =>
      api.apply(tile("after-outage", { group: "Home", name: "After outage" })),
    );
    await retry(
      async () => expect(await tileNames()).toContain("After outage"),
      45,
    );
  }, 90_000);
});
