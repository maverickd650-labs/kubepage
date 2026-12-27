import { setTimeout as sleep } from "node:timers/promises";
import { CustomObjectsApi, type KubernetesListObject } from "@kubernetes/client-node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PageMessage } from "../src/shared/page";
import type { TileResource } from "../src/server/kinds";
import { type RunningServer, startServer } from "../src/server/server";
import { ApiServer, binaries, retry } from "./api-server";

const apiVersion = "kubepage.maverickd650.dev/v1alpha1";
const dashboard = (spec: object, name = "home") => ({
  apiVersion, kind: "Dashboard", metadata: { name, namespace: "default" }, spec,
});
const tile = (name: string, spec: object, namespace = "default") => ({
  apiVersion, kind: "Tile", metadata: { name, namespace }, spec,
});

if (!binaries && process.env.CI) throw new Error("The cluster tests must not be skipped in CI");

describe.skipIf(!binaries)("with a real API server", () => {
  let api: ApiServer;
  let server: RunningServer;

  beforeAll(async () => {
    api = await ApiServer.start();
    server = await startServer(api.kubeConfig, {
      port: 0,
      dashboard: { namespace: "default", name: "home" },
      tileNamespaces: [],
    });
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
  const tileNames = async () => (await read()).page?.groups.flatMap(({ tiles }) => tiles.map(({ name }) => name));

  describe("the resource definitions", () => {
    it.each([
      ["an unknown field", tile("bad", { group: "A", descripton: "x" }), "descripton"],
      ["a missing group", tile("bad", { href: "https://example.com" }), "spec.group"],
      ["both href and routeRef", tile("bad", { group: "A", href: "https://example.com", routeRef: { name: "a" } }), "set href or routeRef, not both"],
      ["a link that is not http", tile("bad", { group: "A", href: "javascript:alert(1)" }), "spec.href"],
      ["an unknown colour", dashboard({ color: "slat" }, "bad"), "spec.color"],
      ["two widgets in one entry", dashboard({ header: [{ search: {}, datetime: {} }] }, "bad"), "spec.header[0]"],
      ["an unknown widget", dashboard({ header: [{ serch: {} }] }, "bad"), "serch"],
      ["custom search without an address", dashboard({ header: [{ search: { provider: "custom" } }] }, "bad"), "set url when provider is custom"],
      ["the same group twice", dashboard({ groups: [{ name: "A" }, { name: "A" }] }, "bad"), "duplicate"],
    ])("reject %s", async (_, resource, message) => {
      await expect(api.apply(resource)).rejects.toThrow(message);
    });
  });

  it("shows, changes and removes tiles without a restart", async () => {
    await retry(async () => expect((await read()).page).toBeNull());

    await api.applyFile("config/examples/home.yaml");
    await api.applyFile("config/examples/tiles.yaml");
    await retry(async () =>
      expect((await read()).page?.groups.map(({ name, tiles }) => [name, tiles.length])).toEqual([
        ["Media", 3], ["Home", 3], ["Observability", 2],
      ]),
    );

    await api.apply(tile("plex", { group: "Media", name: "Cinema", href: "https://plex.example.com" }));
    await retry(async () => expect(await tileNames()).toContain("Cinema"));

    await api.delete(tile("plex", {}));
    await retry(async () => expect(await tileNames()).not.toContain("Cinema"));
  });

  it("pushes a change to an open browser", async () => {
    const abort = new AbortController();
    const { body } = await fetch(`http://127.0.0.1:${server.port}/api/events`, { signal: abort.signal });
    const reader = body!.pipeThrough(new TextDecoderStream()).getReader();
    expect((await reader.read()).value).toContain('"page"');
    await api.apply(tile("pushed", { group: "Home", name: "Pushed" }, "kube-system"));
    expect((await reader.read()).value).toContain('"kube-system/pushed"');
    abort.abort();
  });

  it("takes links from HTTPRoutes and reports what is wrong", async () => {
    const custom = api.kubeConfig.makeApiClient(CustomObjectsApi);
    const status = async (name: string) => {
      const { status } = (await custom.getNamespacedCustomObject({
        group: "kubepage.maverickd650.dev", version: "v1alpha1", namespace: "default", plural: "tiles", name,
      })) as TileResource;
      return [status?.conditions?.[0]?.status, status?.conditions?.[0]?.reason, status?.href];
    };
    const link = async (name: string) =>
      (await read()).page?.groups.flatMap(({ tiles }) => tiles).find((tile) => tile.name === name)?.href;
    const route = (name: string, hostnames?: string[]) => ({
      apiVersion: "gateway.networking.k8s.io/v1", kind: "HTTPRoute", metadata: { name, namespace: "default" }, spec: { hostnames },
    });

    // The Gateway API is not installed yet. The page still works.
    await api.apply(tile("routed", { group: "Home", routeRef: { name: "app", path: "/web" } }));
    await retry(async () => expect(await status("routed")).toEqual(["False", "RoutesUnavailable", undefined]));
    expect(await tileNames()).toContain("routed");

    await api.applyFile("test/fixtures/httproute-crd.yaml");
    await retry(async () => expect(await status("routed")).toEqual(["False", "RouteNotFound", undefined]), 60);

    await api.apply(route("app", ["*.example.com", "app.example.com"]));
    await retry(async () => expect(await status("routed")).toEqual(["True", "Shown", "https://app.example.com/web"]));
    expect(await link("routed")).toBe("https://app.example.com/web");

    await api.apply(route("app", ["new.example.com"]));
    await retry(async () => expect(await link("routed")).toBe("https://new.example.com/web"));

    await api.delete(route("app"));
    await retry(async () => expect(await status("routed")).toEqual(["False", "RouteNotFound", undefined]));
  }, 90_000);

  it("shows whether an app's pods are ready", async () => {
    const pod = {
      apiVersion: "v1", kind: "Pod", metadata: { name: "app-0", namespace: "default", labels: { app: "app" } },
    };
    const pods = async () =>
      (await read()).page?.groups.flatMap(({ tiles }) => tiles).find(({ name }) => name === "pods")?.pods;

    await api.apply(tile("pods", { group: "Home", podLabels: { app: "app" } }));
    await retry(async () => expect(await pods()).toBe("not found"));
    await api.apply({ ...pod, spec: { containers: [{ name: "app", image: "app" }] } });
    await retry(async () => expect(await pods()).toBe("down"));
    await api.applyStatus({ ...pod, status: { phase: "Running", conditions: [{ type: "Ready", status: "True" }] } });
    await retry(async () => expect(await pods()).toBe("running"));
  });

  it("stops writing once every status is right", async () => {
    const custom = api.kubeConfig.makeApiClient(CustomObjectsApi);
    const versions = async () => {
      const { items } = (await custom.listClusterCustomObject({
        group: "kubepage.maverickd650.dev", version: "v1alpha1", plural: "tiles",
      })) as KubernetesListObject<TileResource>;
      expect(items.every(({ metadata, status }) => status?.observedGeneration === metadata?.generation)).toBe(true);
      return items.map(({ metadata }) => metadata?.resourceVersion);
    };
    const settled = await retry(versions);
    await sleep(6_000);
    expect(await versions()).toEqual(settled);
  }, 60_000);

  it("keeps serving through an API server outage and catches up afterwards", async () => {
    const before = await tileNames();
    await api.outage(async () => {
      await sleep(1_500);
      expect(await tileNames()).toEqual(before);
    });
    await retry(() => api.apply(tile("after-outage", { group: "Home", name: "After outage" })));
    await retry(async () => expect(await tileNames()).toContain("After outage"), 45);
  }, 90_000);
});
