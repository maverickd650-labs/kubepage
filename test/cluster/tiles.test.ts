import { afterAll, beforeAll, expect } from "vitest";
import { retry } from "../api-server";
import { textOf } from "../text-of";
import {
  Cluster,
  dashboard,
  it,
  shown,
  statusesSettle,
  tile,
  wrong,
} from "./cluster";

// The tests build on each other: the first puts the examples on the page, and the last looks at every Tile.
let cluster: Cluster;
beforeAll(async () => {
  cluster = await Cluster.start();
}, 60_000);
afterAll(() => cluster?.stop());

it("shows, changes and removes tiles without a restart", async () => {
  const { api } = cluster;
  await retry(async () => expect(await cluster.page()).toBeNull());

  await api.applyFile("config/examples/home.yaml");
  await api.applyFile("config/examples/tiles.yaml");
  await retry(async () =>
    expect(
      (await cluster.page())?.groups.map(({ name, tiles }) => [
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
  await retry(async () =>
    expect(await cluster.tileNames()).toContain("Cinema"),
  );

  await api.delete(tile("plex", {}));
  await retry(async () =>
    expect(await cluster.tileNames()).not.toContain("Cinema"),
  );
});

it("says so when a tile names a Dashboard that is in no namespace", async () => {
  const { api } = cluster;
  await api.apply(tile("lost", { group: "Home" }));
  await cluster.tileBecomes("lost", shown);
  await api.apply(tile("lost", { group: "Home", dashboard: "hoem" }));
  await cluster.tileBecomes("lost", wrong("DashboardNotFound"));

  // Not this server's to judge once the Dashboard exists somewhere.
  await api.apply({
    ...dashboard({}, "elsewhere"),
    metadata: { name: "elsewhere", namespace: "kube-system" },
  });
  await api.apply(tile("lost", { group: "Home", dashboard: "elsewhere" }));
  await statusesSettle();
  expect(await cluster.tileStatus("lost")).toEqual(wrong("DashboardNotFound"));

  await api.apply(tile("lost", { group: "Home" }));
  await cluster.tileBecomes("lost", shown);
}, 60_000);

it("pushes a change to an open browser", async () => {
  const abort = new AbortController();
  const response = await fetch(`${cluster.url}/api/events`, {
    signal: abort.signal,
  });
  const reader = textOf(response).getReader();
  // The version comes first, if the web page has been built.
  let first = "";
  while (!first.includes("event: page")) first += (await reader.read()).value;
  await cluster.api.apply(
    tile("pushed", { group: "Home", name: "Pushed" }, "kube-system"),
  );
  // An answer from the widget in the examples can come in between.
  let pushed = "";
  while (!pushed.includes('"kube-system/pushed"'))
    pushed += (await reader.read()).value;
  abort.abort();
});

it("takes links from HTTPRoutes and reports what is wrong", async () => {
  const { api } = cluster;
  const link = async () =>
    (await cluster.tiles())?.find(({ name }) => name === "routed")?.href;
  const route = (hostnames?: string[]) => ({
    apiVersion: "gateway.networking.k8s.io/v1",
    kind: "HTTPRoute",
    metadata: { name: "app", namespace: "default" },
    spec: { hostnames },
  });

  // The Gateway API is not installed yet. The page still works.
  await api.apply(
    tile("routed", { group: "Home", routeRef: { name: "app", path: "/web" } }),
  );
  await cluster.tileBecomes("routed", wrong("RoutesUnavailable"));
  expect(await cluster.tileNames()).toContain("routed");

  await api.applyFile("test/fixtures/httproute-crd.yaml");
  await cluster.tileBecomes("routed", wrong("RouteNotFound"), { seconds: 60 });

  await api.apply(route(["*.example.com", "app.example.com"]));
  await cluster.tileBecomes("routed", {
    ...shown,
    href: "https://app.example.com/web",
  });
  expect(await link()).toBe("https://app.example.com/web");

  await api.apply(route(["new.example.com"]));
  await retry(async () =>
    expect(await link()).toBe("https://new.example.com/web"),
  );

  await api.delete(route());
  await cluster.tileBecomes("routed", wrong("RouteNotFound"));
}, 90_000);

it("shows whether an app's pods are ready", async () => {
  const { api } = cluster;
  const pod = {
    apiVersion: "v1",
    kind: "Pod",
    metadata: { name: "app-0", namespace: "default", labels: { app: "app" } },
  };
  const pods = async () =>
    (await cluster.tiles())?.find(({ name }) => name === "pods")?.pods;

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

it("stops writing once every status is right", async () => {
  await cluster.expectNoMoreWrites();
}, 60_000);
