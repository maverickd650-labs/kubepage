import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PageMessage } from "../src/shared/page";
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
