import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import type { Secret } from "../src/server/secrets";
import { suggest } from "../src/server/suggestions";
import { checkAddress } from "../src/server/widgets/monitor";
import { Poller } from "../src/server/widgets/poller";
import { type Request, requestWithin } from "../src/server/widgets/request";
import { callTrueNas } from "../src/server/widgets/truenas";
import { resolveWidget } from "../src/server/widgets/resolve";
import type { TileSpec } from "../src/shared/crds.gen";
import { mockApps, startMockApps } from "./mock-apps";

let mock: Awaited<ReturnType<typeof startMockApps>>;
beforeAll(async () => {
  mock = await startMockApps();
});
afterAll(() => void mock.server.close());

const cloudflare = "https://api.cloudflare.com";
const request: Request = (url, options) =>
  requestWithin(2_000)(url.startsWith(cloudflare) ? url.replace(cloudflare, `${mock.url}/cloudflared`) : url, options);

type Widget = NonNullable<TileSpec["widget"]>;
const resolve = (widget: Widget, secret: Secret | undefined) =>
  resolveWidget({ metadata: { name: "app", namespace: "apps" }, spec: { group: "A", widget } }, () => secret);
const apiKeySecretRef = { name: "app", key: "token" };
const tunnel = { accountId: "0123456789abcdef0123456789abcdef", tunnelId: "01234567-89ab-cdef-0123-456789abcdef" };

const all = (url: string): Required<Widget> => ({
  mealie: { url: `${url}/mealie/`, apiKeySecretRef },
  linkwarden: { url: `${url}/linkwarden`, apiKeySecretRef },
  paperlessngx: { url: `${url}/paperlessngx`, apiKeySecretRef },
  plex: { url: `${url}/plex`, apiKeySecretRef },
  stash: { url: `${url}/stash`, apiKeySecretRef },
  filebrowser: { url: `${url}/filebrowser`, apiKeySecretRef },
  grafana: { url: `${url}/grafana`, credentialsSecretRef: { name: "app" } },
  unifi: { url: `${url}/unifi`, apiKeySecretRef },
  cloudflared: { ...tunnel, apiKeySecretRef },
  prometheus: { url: `${url}/prometheus` },
  homeassistant: { url: `${url}/homeassistant`, apiKeySecretRef },
  truenas: { url: `${url}/truenas`, apiKeySecretRef },
  prometheusQuery: {
    url: `${url}/prometheusQuery`,
    queries: [
      { label: "Targets", query: "count(up)" },
      { label: "CPU", query: "scalar(cpu)", format: "percent" },
      { label: "Free", query: "free_bytes", format: "bytes" },
      { label: "None", query: "nothing" },
    ],
  },
});
const secretFor = (name: string): Secret => ({
  // With the newline that a key pasted into a file ends up with.
  data: name === "grafana" ? { username: "admin", password: "grafana-password\n" } : { token: `${name}-key\n` },
});

describe("each app", () => {
  const read = (name: keyof Widget, options: object = {}, secret = secretFor(name)) => {
    const widget = { [name]: { ...all(mock.url)[name], ...options } } as Widget;
    return resolve(widget, secret)?.read?.(request);
  };

  it.each<[keyof Widget, unknown[]]>([
    ["mealie", [412, 2, 18, 64]],
    ["linkwarden", [1234, 2, 57]],
    ["paperlessngx", [3, 1893]],
    ["plex", [1, 842, 97, 310]],
    ["stash", [2100, 15000, 120, 340]],
    ["filebrowser", [{ bytes: 3e12 }, { bytes: 7e12 }, { bytes: 1e13 }]],
    ["grafana", [57, 4, 23, 1]],
    ["unifi", [{ seconds: 1036800 }, "Up", 12, 31]],
    ["cloudflared", ["Healthy", { seconds: expect.closeTo(7200, 0) }]],
    ["prometheus", [148, 2, 150]],
    ["homeassistant", ["2 / 3", "4 / 21", "7 / 12"]],
    ["truenas", [{ percent: 7.5 }, { seconds: 777_600 }, 1]],
    ["prometheusQuery", [148, { percent: 12.34 }, { bytes: 3e12 }, null]],
  ])("%s", async (name, values) => {
    expect(await read(name)).toEqual(values);
    expect(resolve({ [name]: all("http://x")[name] }, secretFor(name))?.labels).toHaveLength(values.length);
  });

  it("covers every widget a Tile can have", () => {
    expect(Object.keys(mockApps)).toEqual(Object.keys(all("")));
  });

  it("follows the optional settings", async () => {
    expect(await read("grafana", { alertmanager: "alertmanager" })).toEqual([57, 4, 23, 2]);
    expect(await read("filebrowser", { source: "documents" })).toEqual([{ bytes: 1e12 }, { bytes: 1e12 }, { bytes: 2e12 }]);
    const show = ["sceneDuration", "scenes", "sceneSize"];
    expect(await read("stash", { show })).toEqual([{ seconds: 3_100_000 }, 2100, { bytes: 4.2e12 }]);
    expect(resolve({ stash: { url: "http://x", show } } as Widget, undefined)?.labels).toEqual([
      "Scenes duration", "Scenes", "Scenes size",
    ]);
    await expect(read("filebrowser", { source: "other" })).rejects.toThrow("The key can't see that source");
  });

  it("does not pick one of several answers to a Prometheus query", async () => {
    await expect(read("prometheusQuery", { queries: [{ label: "Up", query: "up" }] })).rejects.toThrow("more than one number");
  });

  it.each(Object.keys(mockApps).filter((name) => !name.startsWith("prometheus")) as (keyof Widget)[])(
    "%s says when its key is refused",
    async (name) => {
      const wrong = { data: { token: "wrong", username: "admin", password: "wrong" } };
      await expect(read(name, {}, wrong)).rejects.toThrow("The key or password was refused");
    },
  );
});

describe("TrueNAS", () => {
  it.each(["null", "[]", "1", "no JSON"])("can answer %s without stopping the server", async (text) => {
    const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await once(server, "listening");
    server.on("connection", (socket) => {
      socket.send(text);
      setTimeout(() => socket.close(), 50);
    });
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await expect(callTrueNas(url, "key", ["system.info"])).rejects.toThrow(/^(not JSON|The connection was closed)$/);
    server.close();
  });
});

describe("a request", () => {
  const answering = async (status: number, headers: Record<string, string> = {}, wait = 0, body = "<html>") => {
    const server = createServer((_, response) => {
      setTimeout(() => response.writeHead(status, headers).end(body), wait).unref();
    }).listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return {
      url,
      [Symbol.dispose]: () => {
        server.close();
        server.closeAllConnections();
      },
    };
  };

  it("does not follow a redirect, which would carry the key along", async () => {
    using app = await answering(302, { Location: `${mock.url}/mealie` });
    await expect(requestWithin(2_000)(app.url)).rejects.toThrow("Redirected elsewhere");
  });
  it("reports an HTTP error", async () => {
    using app = await answering(503);
    await expect(requestWithin(2_000)(app.url)).rejects.toThrow("HTTP 503");
  });
  it("gives up on an app that does not answer", async () => {
    using app = await answering(200, {}, 5_000);
    await expect(requestWithin(200)(app.url)).rejects.toThrow("No answer within 0.2 seconds");
  });
  it("gives up on an app that switches protocols", async () => {
    using app = await answering(101, { Connection: "Upgrade", Upgrade: "x" });
    await expect(requestWithin(2_000)(app.url)).rejects.toThrow("Can't connect");
    expect(await checkAddress(app.url)).toEqual({ up: false });
  });
  it("does not repeat an answer that is not JSON, which could hold the key", async () => {
    using app = await answering(200);
    await expect(requestWithin(2_000)(app.url)).rejects.toThrow(/^not JSON$/);
  });
  it("does not read an answer that is too large", async () => {
    using app = await answering(200, {}, 0, `[${"{},".repeat(400_000)}{}]`);
    await expect(requestWithin(2_000)(app.url)).rejects.toThrow();
  });
  it("reports an app that is not there", async () => {
    await expect(requestWithin(2_000)("http://127.0.0.1:1")).rejects.toThrow("Can't connect");
  });
});

describe("a monitor", () => {
  const answering = async (answer: (method: string) => number) => {
    const server = createServer((request, response) => response.writeHead(answer(request.method ?? "")).end());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { url, [Symbol.dispose]: () => void server.close() };
  };

  it.each([[200, true], [302, true], [401, true], [403, true], [404, false], [503, false]])("HTTP %i", async (status, up) => {
    using site = await answering(() => status);
    expect(await checkAddress(site.url)).toEqual({ up, milliseconds: expect.any(Number) });
  });
  it("asks again for a site that does not know HEAD", async () => {
    using site = await answering((method) => (method === "HEAD" ? 405 : 200));
    expect(await checkAddress(site.url)).toMatchObject({ up: true });
  });
  it("is down when nothing is there", async () => {
    expect(await checkAddress("http://127.0.0.1:1")).toEqual({ up: false });
  });
});

describe("search suggestions", () => {
  const url = "http://search/?q=";
  it("come from the address in the Dashboard, with the words escaped", async () => {
    const ask = vi.fn(async () => ["a&b", ["a&b c", 1, "a&b d"]]);
    expect(await suggest(url, "a&b", () => ask as Request)).toEqual(["a&b c", "a&b d"]);
    expect(ask).toHaveBeenCalledWith("http://search/?q=a%26b");
  });
  it("are left out when there is no address or no useful answer", async () => {
    const ask = vi.fn(async () => ({}));
    expect(await suggest(undefined, "a", () => ask as Request)).toEqual([]);
    expect(await suggest(url, " ", () => ask as Request)).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
    expect(await suggest(url, "a", () => ask as Request)).toEqual([]);
  });
  it("are not asked for by any number of visitors at once", async () => {
    const ask = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return ["a", ["a b"]];
    });
    await Promise.all(Array.from({ length: 50 }, () => suggest(url, "a", () => ask as Request)));
    expect(ask).toHaveBeenCalledTimes(10);
    expect(await suggest(url, "a", () => ask as Request)).toEqual(["a b"]);
  });
});

describe("the Secret", () => {
  const { mealie } = all("http://mealie");
  it("is waited for", () => {
    const widget = resolve({ mealie }, undefined);
    expect([widget?.read, widget?.problem]).toEqual([undefined, undefined]);
  });
  it("must have the key", () => {
    expect(resolve({ mealie }, { data: { other: "x" } })?.problem).toEqual({
      reason: "SecretKeyNotFound",
      message: "Secret app has no value under the key token.",
    });
  });
  it.each(["constructor", "__proto__", "toString"])("is not searched for what every object has, such as %s", (key) => {
    const widget = { mealie: { ...mealie, apiKeySecretRef: { name: "app", key } } };
    expect(resolve(widget, { data: { other: "x" } })?.problem?.reason).toBe("SecretKeyNotFound");
  });
  it("is not needed where it is optional", () => {
    expect(resolve({ stash: { url: "http://stash" } }, undefined)?.read).toBeDefined();
  });
});

describe("Poller", () => {
  afterEach(() => void vi.useRealTimers());
  const widget = (fingerprint: string, read: () => Promise<number[]>) => ({ labels: ["A"], fingerprint, read });
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it("reads only while someone is watching", async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => [1]);
    const poller = new Poller(() => {});
    poller.update(new Map([["a", widget("1", read)]]));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(read).not.toHaveBeenCalled();

    poller.resume();
    await settle();
    expect(poller.states).toEqual({ a: { values: [1] } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(3);

    poller.pause();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(read).toHaveBeenCalledTimes(3);

    poller.resume();
    expect(poller.states).toEqual({});
    poller.pause();
  });

  it("reads something slow less often, unless it failed", async () => {
    vi.useFakeTimers();
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    const read = vi.fn(async () => [1]).mockRejectedValueOnce(new Error("no"));
    const poller = new Poller(() => {});
    poller.update(new Map([["a", { fingerprint: "1", read, interval: 900_000 }]]));
    poller.resume();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(read).toHaveBeenCalledTimes(2);
    // A page that is closed and opened again gets the same answer without asking.
    poller.pause();
    poller.resume();
    expect(poller.states).toEqual({ a: { values: [1] } });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(read).toHaveBeenCalledTimes(2);
    poller.pause();
    output.mockRestore();
  });

  it("reads again at once when a setting or key changes, and drops the old answer", async () => {
    vi.useFakeTimers();
    let finishOld = (_: number[]) => {};
    const poller = new Poller(() => {});
    poller.resume();
    poller.update(new Map([["a", widget("old", () => new Promise((resolve) => (finishOld = resolve)))]]));
    poller.update(new Map([["a", widget("new", async () => [2])]]));
    await settle();
    finishOld([1]);
    await settle();
    expect(poller.states).toEqual({ a: { values: [2] } });
    poller.pause();
  });

  it("does not pass on what an app or an exception said", async () => {
    vi.useFakeTimers();
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    const poller = new Poller(() => {});
    poller.resume();
    poller.update(
      new Map([["a", widget("1", async () => Promise.reject(new Error("secret detail")))]]),
    );
    await settle();
    expect(poller.states).toEqual({ a: { error: "Unexpected answer" } });
    poller.pause();
    output.mockRestore();
  });
});
