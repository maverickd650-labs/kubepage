import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, expect, onTestFinished } from "vitest";
import { retry } from "../api-server";
import { Cluster, dashboard, it, tile } from "./cluster";

let cluster: Cluster;
beforeAll(async () => {
  cluster = await Cluster.start();
  await cluster.api.applyFile("config/examples/tiles.yaml");
}, 60_000);
afterAll(() => cluster?.stop());

const get = async (url: string) => await (await fetch(url)).text();

it("another replica shows the same page, and one with fewer namespaces shows only their tiles", async () => {
  const { api } = cluster;
  const mock = createServer((_, response) =>
    response.end('["k",["kubectl"]]'),
  ).listen(0, "127.0.0.1");
  onTestFinished(() => void mock.close());
  await once(mock, "listening");
  const others = await Promise.all([
    cluster.startReplica(),
    cluster.startReplica(["default"]),
    cluster.startReplica(["default", "kube-system"]),
  ]);

  const suggestionsUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}/?q=`;
  await api.apply(dashboard({ header: [{ search: { suggestionsUrl } }] }));
  await api.apply(tile("near", { group: "Home" }));
  await api.apply(tile("far", { group: "Home" }, "kube-system"));
  await retry(async () => {
    const [replica, near, both] = await Promise.all(
      others.map((url) => get(`${url}/api/page`)),
    );
    const page = await get(`${cluster.url}/api/page`);
    expect(page).toContain('"kube-system/far"');
    expect(page).toContain('"search"');
    expect(replica).toBe(page);
    expect(both).toBe(page);
    expect(near).toContain('"default/near"');
    expect(near).not.toContain('"kube-system/');
  });
  expect(await get(`${cluster.url}/api/suggestions?q=k`)).toBe('["kubectl"]');
}, 60_000);

it("stops writing once every status is right", async () => {
  await cluster.expectNoMoreWrites();
}, 60_000);

it("keeps serving through an API server outage and catches up afterwards", async () => {
  const before = await cluster.tileNames();
  await cluster.api.outage(async () => {
    await sleep(1_500);
    expect(await cluster.tileNames()).toEqual(before);
  });
  await retry(() =>
    cluster.api.apply(
      tile("after-outage", { group: "Home", name: "After outage" }),
    ),
  );
  await retry(
    async () => expect(await cluster.tileNames()).toContain("After outage"),
    45,
  );
}, 90_000);
