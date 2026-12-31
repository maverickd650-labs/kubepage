import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import type { KubeConfig } from "@kubernetes/client-node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createApp } from "../src/server/app";
import { readConfig } from "../src/server/config";
import { Feed } from "../src/server/feed";
import { Permission } from "../src/server/permission";
import { SecretStore } from "../src/server/secrets";
import { StatusWriter } from "../src/server/status";
import { headerReader } from "../src/server/widgets/header";
import { requestWithin } from "../src/server/widgets/request";
import { textOf } from "./text-of";

/** Stands in for the API server where a real one can't be made to fail in the right way. */
const kubeConfig = (api: object) =>
  ({ makeApiClient: () => api }) as unknown as KubeConfig;
const httpError = (code: number) =>
  Object.assign(new Error("the answer"), { code });

let output: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  output = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("readConfig", () => {
  it("has defaults for everything", () => {
    expect(readConfig({})).toEqual({
      port: 3000,
      dashboard: { name: "home", namespace: "default" },
      tileNamespaces: [],
    });
  });
  it("reads the environment", () => {
    const env = {
      PORT: "8080",
      DASHBOARD_NAME: "main",
      DASHBOARD_NAMESPACE: "web",
      TILE_NAMESPACES: "a, b,,a",
    };
    expect(readConfig(env)).toEqual({
      port: 8080,
      dashboard: { name: "main", namespace: "web" },
      tileNamespaces: ["a", "b"],
    });
  });
  it.each(["http", "-1", "65536", "80.5"])("refuses the port %s", (PORT) => {
    expect(() => readConfig({ PORT })).toThrow("PORT is not valid");
  });
});

describe("Feed", () => {
  it("turns a burst of changes into one message, and sends nothing when nothing changed", async () => {
    vi.useFakeTimers();
    let value: number | undefined;
    const build = vi.fn(() => (value === undefined ? undefined : { value }));
    const feed = new Feed(build);
    const received: string[] = [];
    const stop = feed.subscribe((message) => received.push(message));
    const change = (next: number) => {
      value = next;
      for (let i = 0; i < 5; i++) feed.schedule();
      vi.advanceTimersByTime(100);
    };
    feed.refresh();
    expect(feed.latest).toBeUndefined();
    change(1);
    change(1);
    change(2);
    expect(build).toHaveBeenCalledTimes(4);
    expect(received).toEqual(['{"value":1}', '{"value":2}']);
    stop();
    change(3);
    expect(received).toHaveLength(2);
    expect(feed.latest).toBe('{"value":3}');
  });
});

describe("the HTTP server", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "kubepage-web-"));
    await mkdir(join(dir, "assets"));
    await writeFile(join(dir, "index.html"), "<div id=root>");
    await writeFile(join(dir, "assets/app-1a2b.js"), "1");
  });
  afterAll(() => rm(dir, { recursive: true }));

  const start = (message?: object) => {
    let current = message;
    const page = new Feed(() => current);
    const widgets = new Feed(() => ({ tiles: {} }));
    page.refresh();
    widgets.refresh();
    const onWatched = vi.fn();
    const suggest = vi.fn(async (words: string) => [`${words}!`]);
    return {
      app: createApp(
        { page, widgets, suggest, onWatched },
        relative(process.cwd(), dir),
      ),
      onWatched,
      change(next: object) {
        current = next;
        page.refresh();
      },
    };
  };

  it("is alive at once but ready only when the resources have been read", async () => {
    const { app, change } = start();
    const statuses = () =>
      Promise.all(
        ["/healthz", "/readyz", "/api/page"].map(
          async (path) => (await app.request(path)).status,
        ),
      );
    expect(await statuses()).toEqual([200, 503, 503]);
    change({ page: null });
    expect(await statuses()).toEqual([200, 200, 200]);
  });

  it("lets browsers keep only the files whose names change with their contents", async () => {
    const { app } = start({ page: null });
    const caching = async (path: string) => {
      const { status, headers } = await app.request(path);
      return [status, headers.get("cache-control")];
    };
    expect(await caching("/assets/app-1a2b.js")).toEqual([
      200,
      "public, max-age=31536000, immutable",
    ]);
    expect(await caching("/assets/gone.js")).toEqual([404, "no-cache"]);
    expect(await caching("/")).toEqual([200, "no-cache"]);
    expect(await caching("/api/page")).toEqual([200, "no-store"]);
  });

  it("does not serve files from outside its folder", async () => {
    const { app } = start();
    expect((await app.request("/..%2f..%2fetc/passwd")).status).toBe(404);
  });

  it("passes the words on for suggestions", async () => {
    const { app } = start();
    expect(
      await (await app.request("/api/suggestions?q=a%26b")).json(),
    ).toEqual(["a&b!"]);
    expect(await (await app.request("/api/suggestions")).json()).toEqual(["!"]);
  });

  it("streams changes, keeps quiet connections open, and knows when nobody is watching", async () => {
    vi.useFakeTimers();
    const { app, onWatched, change } = start({ page: 1 });
    const connect = async () => {
      const abort = new AbortController();
      const reader = textOf(
        await app.request("/api/events", { signal: abort.signal }),
      ).getReader();
      return {
        next: async () => (await reader.read()).value,
        leave: () => reader.cancel(),
      };
    };
    const first = await connect();
    expect(await first.next()).toMatch(
      /^event: version\ndata: [0-9a-f]{16}\n\n$/,
    );
    expect(await first.next()).toBe('event: page\ndata: {"page":1}\n\n');
    expect(await first.next()).toBe('event: widgets\ndata: {"tiles":{}}\n\n');
    change({ page: 2 });
    expect(await first.next()).toBe('event: page\ndata: {"page":2}\n\n');
    const quiet = first.next();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await quiet).toBe("event: alive\ndata: \n\n");

    const second = await connect();
    await first.leave();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onWatched.mock.calls).toEqual([[true]]);
    await second.leave();
    await vi.waitFor(() =>
      expect(onWatched.mock.calls).toEqual([[true], [false]]),
    );
  });
});

describe("SecretStore", () => {
  const encoded = (value: string) => ({
    data: { token: Buffer.from(value).toString("base64") },
  });
  const start = () => {
    const get = vi.fn(async (_: object): Promise<object> => encoded("one"));
    const onChange = vi.fn();
    const store = new SecretStore(
      kubeConfig({ readNamespacedSecret: get }),
      onChange,
    );
    return { get, onChange, store, read: () => store.read("apps", "key") };
  };
  beforeEach(() => void vi.useFakeTimers());

  it("picks up a changed value within a minute, and reports only changes", async () => {
    const { get, onChange, store, read } = start();
    expect(read()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(read()).toEqual({ data: { token: "one" } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onChange).toHaveBeenCalledTimes(1);
    get.mockResolvedValue(encoded("two"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read()).toEqual({ data: { token: "two" } });
    expect(onChange).toHaveBeenCalledTimes(2);
    store.stop();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("keeps the last value while the API server is in trouble, but not once the Secret is gone", async () => {
    const { get, store, read } = start();
    read();
    await vi.advanceTimersByTimeAsync(0);
    get.mockRejectedValue(httpError(500));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read()).toEqual({ data: { token: "one" } });
    expect(output).toHaveBeenCalledTimes(1);
    get.mockRejectedValue(httpError(404));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read()).toMatchObject({ problem: { reason: "SecretNotFound" } });
    store.stop();
  });

  it("forgets a Secret that no Tile names any more", async () => {
    const { get, store, read } = start();
    read();
    await vi.advanceTimersByTimeAsync(0);
    store.prune();
    store.prune();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(get).toHaveBeenCalledTimes(1);
    expect(read()).toBeUndefined();
    store.stop();
  });
});

describe("Permission", () => {
  const start = () => {
    const ask = vi.fn(
      async (_: object): Promise<object> => ({ status: { allowed: true } }),
    );
    const onChange = vi.fn();
    const action = { group: "a", resource: "things", verb: "list" };
    const permission = new Permission(
      kubeConfig({ createSelfSubjectAccessReview: ask }),
      action,
      onChange,
    );
    return { action, ask, onChange, permission };
  };
  beforeEach(() => void vi.useFakeTimers());

  it("asks once something needs it, and reports only changes", async () => {
    const { action, ask, onChange, permission } = start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ask).not.toHaveBeenCalled();

    expect(permission.allowed()).toBeUndefined();
    permission.allowed();
    await vi.advanceTimersByTimeAsync(0);
    expect(permission.allowed()).toBe(true);
    expect(ask.mock.calls).toEqual([
      [{ body: { spec: { resourceAttributes: action } } }],
    ]);

    // Taken away: noticed within a minute. Given back: within ten seconds.
    ask.mockResolvedValue({ status: { allowed: false } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(permission.allowed()).toBe(false);
    ask.mockResolvedValue({ status: { allowed: true } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(permission.allowed()).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onChange).toHaveBeenCalledTimes(3);
    permission.stop();
  });

  it("keeps the last answer while the API server is in trouble", async () => {
    const { ask, permission } = start();
    ask.mockRejectedValue(httpError(500));
    permission.allowed();
    await vi.advanceTimersByTimeAsync(0);
    expect(permission.allowed()).toBeUndefined();
    ask.mockResolvedValue({ status: { allowed: false } });
    await vi.advanceTimersByTimeAsync(10_000);
    ask.mockRejectedValue(httpError(500));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(permission.allowed()).toBe(false);
    expect(output).toHaveBeenCalledTimes(2);
    permission.stop();
  });

  it("takes an answer that doesn't say yes as a no", async () => {
    const { ask, permission } = start();
    ask.mockResolvedValue({});
    permission.allowed();
    await vi.advanceTimersByTimeAsync(0);
    expect(permission.allowed()).toBe(false);
    permission.stop();
  });

  it("claims nothing is missing where it may not ask", async () => {
    const { ask, permission } = start();
    ask.mockRejectedValue(httpError(403));
    permission.allowed();
    await vi.advanceTimersByTimeAsync(0);
    expect(permission.allowed()).toBe(true);
    permission.stop();
  });

  it("stops asking when nothing needs it any more", async () => {
    const { ask, permission } = start();
    permission.allowed();
    permission.prune();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ask).toHaveBeenCalledTimes(2);
    permission.prune();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(permission.allowed()).toBeUndefined();
    permission.stop();
    // The answer to that last question came too late to count.
    await vi.advanceTimersByTimeAsync(600_000);
    expect(ask).toHaveBeenCalledTimes(3);
  });
});

describe("StatusWriter", () => {
  const dashboard = (generation = 1) => ({
    metadata: { name: "home", namespace: "default", uid: "1", generation },
    spec: {},
  });
  const start = () => {
    const patch = vi.fn(async (_: object) => ({}));
    const again = vi.fn();
    return {
      patch,
      again,
      writer: new StatusWriter(
        kubeConfig({ patchNamespacedCustomObjectStatus: patch }),
        again,
      ),
    };
  };
  beforeEach(() => void vi.useFakeTimers());

  it("does not write the same resource twice in five seconds, but comes back to it", async () => {
    const { patch, again, writer } = start();
    writer.update(dashboard(1), []);
    writer.update(dashboard(2), []);
    expect(patch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(again).toHaveBeenCalledTimes(1);
    writer.update(dashboard(2), []);
    expect(patch).toHaveBeenCalledTimes(2);
  });

  it("tries again after a failure, and says so once", async () => {
    const { patch, again, writer } = start();
    patch.mockRejectedValue(httpError(403));
    for (let attempt = 1; attempt <= 2; attempt++) {
      writer.update(dashboard(), []);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(again).toHaveBeenCalledTimes(attempt);
    }
    expect(output).toHaveBeenCalledTimes(1);
  });

  it("does nothing about a resource that was deleted, or after it is stopped", async () => {
    const { patch, again, writer } = start();
    patch.mockRejectedValue(httpError(404));
    writer.update(dashboard(), []);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(again).not.toHaveBeenCalled();
    writer.stop();
    writer.update(dashboard(), []);
    expect(patch).toHaveBeenCalledTimes(1);
  });
});

describe("the cluster's numbers", () => {
  const read = (
    api: object,
    header = [{ cluster: {} }] as Parameters<
      ReturnType<typeof headerReader>
    >[0],
  ) =>
    headerReader(kubeConfig(api))(header)
      .get("0")
      ?.read?.(requestWithin(1_000));
  const failing = (error: unknown) => ({
    listNode: async () => ({ items: [] }),
    listClusterCustomObject: async () => Promise.reject(error),
  });

  it.each([
    [403, "kubepage is not allowed to read this"],
    [404, "metrics-server is not installed"],
    [500, "Can't reach the API server"],
  ])("HTTP %i", async (code, message) => {
    await expect(read(failing(httpError(code)))).rejects.toThrow(message);
  });
  it("are given up on after ten seconds", async () => {
    vi.useFakeTimers();
    const never = () => new Promise(() => {});
    const answer = expect(
      read({ listNode: never, listClusterCustomObject: never }),
    ).rejects.toThrow("No answer from the API server");
    await vi.advanceTimersByTimeAsync(10_000);
    await answer;
  });
  it("say when the namespace has no Longhorn", async () => {
    const api = { listNamespacedCustomObject: async () => ({ items: [] }) };
    await expect(
      read(api, [{ longhorn: { namespace: "other" } }]),
    ).rejects.toThrow("No Longhorn nodes in that namespace");
  });
});
