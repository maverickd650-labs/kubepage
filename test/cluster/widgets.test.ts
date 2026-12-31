import { afterAll, beforeAll, expect, onTestFinished } from "vitest";
import { retry } from "../api-server";
import { startMockApps } from "../mock-apps";
import {
  Cluster,
  dashboard,
  it,
  rbac,
  shown,
  tile,
  user,
  wrong,
} from "./cluster";

let cluster: Cluster;
beforeAll(async () => {
  cluster = await Cluster.start();
  await cluster.api.apply(dashboard({}));
}, 60_000);
afterAll(() => cluster?.stop());

/** Makes widgets for a stand-in Mealie, which runs until the test ends. */
const startMealie = async () => {
  const { url, server } = await startMockApps();
  onTestFinished(() => void server.close());
  return (ref: object = {}) => ({
    mealie: {
      url: `${url}/mealie`,
      apiKeySecretRef: { name: "keys", key: "token", ...ref },
    },
  });
};
const secret = {
  apiVersion: "v1",
  kind: "Secret",
  metadata: { name: "keys", namespace: "default" },
  stringData: { token: "mealie-key" },
};

it("shows whether a site is up", async () => {
  const received = await cluster.listen();
  await cluster.api.apply(
    tile("site", {
      group: "Home",
      monitor: {
        url: `${cluster.url}/api/page`,
        upCodes: ["200-299", 304],
      },
    }),
  );
  await retry(async () =>
    expect(received()).toMatch(
      /"default\/site":\{"values":\{"up":true,"milliseconds":\d+\}\}/,
    ),
  );
});

it("shows an app's numbers with a key from a Secret, without giving the key away", async () => {
  const mealie = await startMealie();
  const received = await cluster.listen();
  await cluster.api.apply(tile("numbers", { group: "Home", widget: mealie() }));
  await cluster.tileBecomes("numbers", wrong("SecretNotFound"));
  await retry(async () =>
    expect(received()).toContain('"default/numbers":{"error":"Not set up'),
  );

  // It looks again by itself, so the Secret may come after the Tile.
  await cluster.api.apply(secret);
  await cluster.tileBecomes("numbers", shown);
  await retry(async () =>
    expect(received()).toContain('"default/numbers":{"values":[412,2,18,64]}'),
  );
  expect(received()).toContain(
    '"labels":["Recipes","Users","Categories","Tags"]',
  );
  expect(received()).not.toContain("mealie-key");
}, 60_000);

it("lets a Tile elsewhere use the same Secret, but none that kubepage was not given", async () => {
  const { api } = cluster;
  const mealie = await startMealie();
  const received = await cluster.listen();
  const forbidden = wrong("SecretForbidden");
  await api.apply(secret);

  const elsewhere = { group: "Home", widget: mealie({ namespace: "default" }) };
  await api.apply(tile("numbers", elsewhere, "kube-system"));
  await retry(async () =>
    expect(received()).toContain(
      '"kube-system/numbers":{"values":[412,2,18,64]}',
    ),
  );

  const otherNamespace = { group: "Home", widget: mealie() };
  await api.apply(tile("other-namespace", otherNamespace, "kube-system"));
  await cluster.tileBecomes("other-namespace", forbidden, {
    namespace: "kube-system",
  });

  const otherName = { group: "Home", widget: mealie({ name: "other" }) };
  await api.apply(tile("other-name", otherName));
  await cluster.tileBecomes("other-name", forbidden);
}, 60_000);

/** Puts in what metrics-server and Longhorn would say about a cluster of one node. */
const addNodeInUse = async () => {
  const { api } = cluster;
  const node = { apiVersion: "v1", kind: "Node", metadata: { name: "node-1" } };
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
        diskStatus: { disk: { storageAvailable: 600, storageMaximum: 1000 } },
      },
    }),
  );
};

it("shows the use of the cluster and of Longhorn", async () => {
  const received = await cluster.listen();

  // Neither metrics-server nor Longhorn is there yet.
  await cluster.api.apply(
    dashboard({ header: [{ cluster: { nodes: true } }, { longhorn: {} }] }),
  );
  await retry(async () =>
    expect(received()).toContain(
      '"0":{"error":"metrics-server is not installed"},"1":{"error":"Longhorn is not installed"}',
    ),
  );

  await addNodeInUse();
  const amounts =
    '"used":{"cpu":2,"memory":8589934592},"total":{"cpu":8,"memory":34359738368}';
  await retry(async () => {
    expect(received()).toContain(
      `{"usage":[{"name":"cluster",${amounts}},{"name":"node-1",${amounts}}]}`,
    );
    expect(received()).toContain(
      '{"disks":[{"name":"longhorn","free":600,"total":1000}]}',
    );
  }, 45);
}, 90_000);

const vault = { kind: "ClusterSecretStore", name: "vault" };
const externalSecrets: {
  name: string;
  store: object;
  ready?: string;
  namespace?: string;
}[] = [
  { name: "synced", store: vault, ready: "True" },
  {
    name: "failing",
    store: vault,
    ready: "False",
    namespace: "kube-system",
  },
  { name: "new", store: vault },
  { name: "other", store: { ...vault, name: "other" }, ready: "True" },
  // A store of the same name that belongs to a namespace.
  { name: "own", store: { ...vault, kind: "SecretStore" }, ready: "True" },
  { name: "entries", store: {}, ready: "True" },
];

const addExternalSecrets = async () => {
  const { api } = cluster;
  await api.applyFile("test/fixtures/external-secret-crd.yaml");
  for (const { name, store, ready, namespace = "default" } of externalSecrets) {
    const resource = {
      apiVersion: "external-secrets.io/v1",
      kind: "ExternalSecret",
      metadata: { name, namespace },
      spec: { secretStoreRef: store },
    };
    await retry(() => api.apply(resource));
    if (ready)
      await api.applyStatus({
        ...resource,
        status: { conditions: [{ type: "Ready", status: ready }] },
      });
  }
};

const allowListingExternalSecrets = async () => {
  const name = "kubepage-external-secrets";
  await cluster.api.apply({
    apiVersion: rbac,
    kind: "ClusterRole",
    metadata: { name },
    rules: [
      {
        apiGroups: ["external-secrets.io"],
        resources: ["externalsecrets"],
        verbs: ["list"],
      },
    ],
  });
  await cluster.api.apply({
    apiVersion: rbac,
    kind: "ClusterRoleBinding",
    metadata: { name },
    roleRef: {
      apiGroup: "rbac.authorization.k8s.io",
      kind: "ClusterRole",
      name,
    },
    subjects: [user],
  });
};

it("counts the ExternalSecrets of one ClusterSecretStore, once it may list them", async () => {
  await addExternalSecrets();
  await cluster.api.apply(
    tile("vault", {
      group: "Home",
      widget: { externalSecrets: { clusterSecretStore: "vault" } },
    }),
  );
  const received = await cluster.listen();
  await cluster.tileBecomes("vault", wrong("ExternalSecretsForbidden"));
  await retry(async () =>
    expect(received()).toContain('"default/vault":{"error":"Not set up'),
  );

  await allowListingExternalSecrets();
  await retry(
    async () =>
      expect(received()).toContain('"default/vault":{"values":[3,1,1,null]}'),
    45,
  );
  await cluster.tileBecomes("vault", shown);
}, 90_000);

it("stops writing once every status is right", async () => {
  await cluster.expectNoMoreWrites();
}, 60_000);
