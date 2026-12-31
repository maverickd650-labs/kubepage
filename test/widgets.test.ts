import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { WebSocketServer } from "ws";
import type { TileSpec } from "../src/crds/tile";
import type { Secret } from "../src/server/secrets";
import { suggest } from "../src/server/suggestions";
import type { ExternalSecret } from "../src/server/widgets/api-server";
import { callTrueNas } from "../src/server/widgets/apps/truenas";
import { checkAddress } from "../src/server/widgets/monitor";
import { Poller } from "../src/server/widgets/poller";
import { type Request, requestWithin } from "../src/server/widgets/request";
import { resolveWidget } from "../src/server/widgets/resolve";
import { mockApps, startMockApps } from "./mock-apps";

let mock: Awaited<ReturnType<typeof startMockApps>>;
beforeAll(async () => {
  mock = await startMockApps();
});
afterAll(() => void mock.server.close());

/** The apps with an address of their own, which these tests send to the stand-ins. */
const services: [address: string, name: string][] = [
  ["https://api.cloudflare.com", "cloudflared"],
  ["https://api.smtp2go.com", "smtp2go"],
];
const request: Request = (url, options) => {
  const service = services.find(([address]) => url.startsWith(`${address}/`));
  return requestWithin(2_000)(
    service ? url.replace(service[0], `${mock.url}/${service[1]}`) : url,
    options,
  );
};

type Widget = NonNullable<TileSpec["widget"]>;
const synced = (status: "True" | "False", secondsAgo: number) => ({
  status: {
    refreshTime: new Date(Date.now() - secondsAgo * 1000).toISOString(),
    conditions: [{ type: "Ready", status }],
  },
});
const externalSecrets = async (store: string): Promise<ExternalSecret[]> =>
  store === "vault"
    ? [synced("True", 7200), synced("True", 600), synced("False", 9000), {}]
    : [];
const resolve = (widget: Widget, secret: Secret | undefined) =>
  resolveWidget(
    {
      metadata: { name: "app", namespace: "apps" },
      spec: { group: "A", widget },
    },
    () => secret,
    externalSecrets,
    () => true,
  );
const apiKeySecretRef = { name: "app", key: "token" };
const tunnel = {
  accountId: "0123456789abcdef0123456789abcdef",
  tunnelId: "01234567-89ab-cdef-0123-456789abcdef",
};

const all = (url: string): Required<Widget> => ({
  mealie: { url: `${url}/mealie/`, apiKeySecretRef },
  linkwarden: { url: `${url}/linkwarden`, apiKeySecretRef },
  paperlessngx: { url: `${url}/paperlessngx`, apiKeySecretRef },
  plex: { url: `${url}/plex`, apiKeySecretRef },
  stash: { url: `${url}/stash`, apiKeySecretRef },
  filebrowser: { url: `${url}/filebrowser`, apiKeySecretRef },
  pocketid: { url: `${url}/pocketid`, apiKeySecretRef },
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
  externalSecrets: { clusterSecretStore: "vault" },
  renovateOperator: { url: `${url}/renovateOperator` },
  alertmanager: { url: `${url}/alertmanager` },
  garage: { url: `${url}/garage`, apiKeySecretRef },
  smtp2go: { apiKeySecretRef },
});
const secretFor = (name: string): Secret => ({
  // With the newline that a key pasted into a file ends up with.
  data:
    name === "grafana"
      ? { username: "admin", password: "grafana-password\n" }
      : { token: `${name}-key\n` },
});

describe("each app", () => {
  const read = (
    name: keyof Widget,
    options: object = {},
    secret = secretFor(name),
  ) => {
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
    ["pocketid", [5, 3, 14, 9]],
    ["grafana", [57, 4, 23, 1]],
    ["unifi", [{ seconds: 1036800 }, "Up", 12, 31]],
    ["cloudflared", ["Healthy", { seconds: expect.closeTo(7200, 0) }]],
    ["prometheus", [148, 2, 150]],
    ["homeassistant", ["2 / 3", "4 / 21", "7 / 12"]],
    ["truenas", [{ percent: 7.5 }, { seconds: 777_600 }, 1]],
    ["prometheusQuery", [148, { percent: 12.34 }, { bytes: 3e12 }, null]],
    ["externalSecrets", [4, 2, 1, { seconds: expect.closeTo(600, 0) }]],
    ["renovateOperator", [3, 8, 5, 1]],
    ["alertmanager", [4, 1, 2, 1]],
    ["garage", [6, 48210, { bytes: 3e11 }, { bytes: 8e12 }]],
    ["smtp2go", [214, 786]],
  ])("%s", async (name, values) => {
    expect(await read(name)).toEqual(values);
    expect(
      resolve({ [name]: all("http://x")[name] }, secretFor(name))?.labels,
    ).toHaveLength(values.length);
  });

  it("covers every widget a Tile can have", () => {
    // This one asks the Kubernetes API, not an app.
    const { externalSecrets: _, ...asked } = all("");
    expect(Object.keys(mockApps)).toEqual(Object.keys(asked));
  });

  it("shows no last sync for a store that nothing uses", async () => {
    expect(
      await read("externalSecrets", { clusterSecretStore: "other" }),
    ).toEqual([0, 0, 0, null]);
  });

  it("follows the optional settings", async () => {
    expect(await read("grafana", { alertmanager: "alertmanager" })).toEqual([
      57, 4, 23, 2,
    ]);
    expect(await read("filebrowser", { source: "documents" })).toEqual([
      { bytes: 1e12 },
      { bytes: 1e12 },
      { bytes: 2e12 },
    ]);
    const show = ["sceneDuration", "scenes", "sceneSize"];
    expect(await read("stash", { show })).toEqual([
      { seconds: 3_100_000 },
      2100,
      { bytes: 4.2e12 },
    ]);
    expect(
      resolve({ stash: { url: "http://x", show } } as Widget, undefined)
        ?.labels,
    ).toEqual(["Scenes duration", "Scenes", "Scenes size"]);
    await expect(read("filebrowser", { source: "other" })).rejects.toThrow(
      "The key can't see that source",
    );
  });

  it("shows the answer to a Prometheus query as a duration", async () => {
    const queries = [
      { label: "Age", query: "count(up)", format: "duration" as const },
    ];
    expect(await read("prometheusQuery", { queries })).toEqual([
      { seconds: 148 },
    ]);
  });

  it("asks a Stash that has no sign-in without a key", async () => {
    const ask = vi.fn<Request>(async () => ({
      data: { stats: { scene_count: 7 } },
    }));
    const widget: Widget = { stash: { url: "http://stash", show: ["scenes"] } };
    expect(await resolve(widget, undefined)?.read?.(ask)).toEqual([7]);
    expect(ask).toHaveBeenCalledExactlyOnceWith(
      "http://stash/graphql",
      expect.objectContaining({ headers: {} }),
    );
  });

  it.each([
    [undefined, "https://api.smtp2go.com/v3/stats/email_cycle"],
    ["eu" as const, "https://eu-api.smtp2go.com/v3/stats/email_cycle"],
  ])("asks SMTP2GO in the region %s with POST", async (region, address) => {
    const ask = vi.fn<Request>(async () => ({
      data: { cycle_used: 1, cycle_remaining: 999 },
    }));
    const widget: Widget = {
      smtp2go: { ...(region && { region }), apiKeySecretRef },
    };
    await resolve(widget, secretFor("smtp2go"))?.read?.(ask);
    expect(ask).toHaveBeenCalledExactlyOnceWith(address, {
      headers: { "X-Smtp2go-Api-Key": "smtp2go-key" },
      body: {},
    });
  });

  it("does not pick one of several answers to a Prometheus query", async () => {
    await expect(
      read("prometheusQuery", { queries: [{ label: "Up", query: "up" }] }),
    ).rejects.toThrow("more than one number");
  });

  it.each(
    Object.keys(mockApps).filter(
      (name) => mockApps[name]?.auth || name === "truenas",
    ) as (keyof Widget)[],
  )("%s says when its key is refused", async (name) => {
    const wrong = {
      data: { token: "wrong", username: "admin", password: "wrong" },
    };
    await expect(read(name, {}, wrong)).rejects.toThrow(
      "The key or password was refused",
    );
  });

  // TrueNAS does not answer over HTTP. It has its own tests below.
  it.each(
    Object.keys(mockApps).filter(
      (name) => name !== "truenas",
    ) as (keyof Widget)[],
  )(
    "%s shows a problem rather than wrong numbers when the answer has changed",
    async (name) => {
      const widget = { [name]: all("http://app")[name] } as Widget;
      await expect(
        resolve(widget, secretFor(name))?.read?.(async () => ({})),
      ).rejects.toThrow();
    },
  );

  describe("without everything the app can have", () => {
    const answer = (name: keyof Widget, answers: Record<string, unknown>) =>
      resolve(
        { [name]: all("http://app")[name] } as Widget,
        secretFor(name),
      )?.read?.(async (url) => {
        const { pathname } = new URL(url);
        return Object.entries(answers).find(([end]) =>
          pathname.endsWith(end),
        )?.[1];
      });

    it("UniFi has no gateway", async () => {
      expect(
        await answer("unifi", {
          "/health": { data: [{ subsystem: "wlan", num_user: 3 }] },
        }),
      ).toEqual([null, null, null, 3]);
    });
    it("UniFi has lost its internet connection", async () => {
      const wan = {
        subsystem: "wan",
        status: "error",
        "gw_system-stats": { uptime: "60" },
      };
      expect(await answer("unifi", { "/health": { data: [wan] } })).toEqual([
        { seconds: 60 },
        "Down",
        null,
        null,
      ]);
    });
    it("Renovate Operator has not finished a run", async () => {
      const projects = [{ name: "example/one", status: "scheduled" }];
      expect(
        await answer("renovateOperator", { "/renovatejobs": [{ projects }] }),
      ).toEqual([1, null, null, 0]);
    });
    it("Alertmanager has no alerts", async () => {
      expect(await answer("alertmanager", { "/api/v2/alerts": [] })).toEqual([
        0, 0, 0, 0,
      ]);
    });
    it("Garage has too many buckets to count the objects", async () => {
      expect(
        await answer("garage", {
          "/GetClusterStatistics": { freeform: "", bucketCount: 1000 },
        }),
      ).toEqual([1000, null, null, null]);
    });
    it("Garage is older than 2.3", async () => {
      await expect(
        answer("garage", { "/GetClusterStatistics": { freeform: "" } }),
      ).rejects.toThrow("Needs Garage 2.3 or later");
    });
    it("Paperless-ngx has no inbox tag", async () => {
      expect(
        await answer("paperlessngx", {
          "/statistics/": { documents_total: 5, documents_inbox: null },
        }),
      ).toEqual([null, 5]);
    });
    it("Plex has no libraries", async () => {
      const answers = {
        "/sessions": { MediaContainer: { size: 0 } },
        "/sections": { MediaContainer: {} },
      };
      expect(await answer("plex", answers)).toEqual([0, 0, 0, 0]);
    });
    it("Plex lists more libraries than kubepage should ask about", async () => {
      const asked: string[] = [];
      const libraries = Array(50_000).fill({ type: "movie", key: "1" });
      const widget = resolve(
        { plex: all("http://app").plex } as Widget,
        secretFor("plex"),
      );
      await expect(
        widget?.read?.(async (url) => {
          asked.push(url);
          return { MediaContainer: { size: 0, Directory: libraries } };
        }),
      ).rejects.toThrow("Too many libraries");
      expect(asked).toHaveLength(2);
    });
    it("Home Assistant answers with more than was asked for", async () => {
      await expect(
        answer("homeassistant", { "/template": Array(4).fill([1, 2]) }),
      ).rejects.toThrow("expected three counts");
    });
    it("the tunnel never connected", async () => {
      const { tunnelId } = tunnel;
      expect(
        await answer("cloudflared", {
          [tunnelId]: { result: { status: "inactive", conns_active_at: null } },
        }),
      ).toEqual(["Inactive", null]);
      await expect(
        answer("cloudflared", { [tunnelId]: { result: { status: "new" } } }),
      ).rejects.toThrow(/^unknown status$/);
    });
    it("a Prometheus query divides by zero", async () => {
      const result = [{ metric: {}, value: [0, "NaN"] }];
      const answers = { "/query": { data: { resultType: "vector", result } } };
      expect(await answer("prometheusQuery", answers)).toEqual([
        null,
        null,
        null,
        null,
      ]);
    });
  });
});

describe("a request", () => {
  const answering = async (
    status: number,
    headers: Record<string, string> = {},
    wait = 0,
    body = "<html>",
  ) => {
    const server = createServer((_, response) => {
      setTimeout(
        () => response.writeHead(status, headers).end(body),
        wait,
      ).unref();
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
    await expect(requestWithin(2_000)(app.url)).rejects.toThrow(
      "Redirected elsewhere",
    );
  });
  it("reports an HTTP error", async () => {
    using app = await answering(503);
    await expect(requestWithin(2_000)(app.url)).rejects.toThrow("HTTP 503");
  });
  it("gives up on an app that does not answer", async () => {
    using app = await answering(200, {}, 5_000);
    await expect(requestWithin(200)(app.url)).rejects.toThrow(
      "No answer within 0.2 seconds",
    );
  });
  it("gives up on an app that switches protocols", async () => {
    using app = await answering(101, { Connection: "Upgrade", Upgrade: "x" });
    await expect(requestWithin(2_000)(app.url)).rejects.toThrow(
      "Can't connect",
    );
    expect(await checkAddress({ url: app.url })).toEqual({ up: false });
  });
  it("does not repeat an answer that is not JSON, which could hold the key", async () => {
    using app = await answering(200);
    await expect(requestWithin(2_000)(app.url)).rejects.toThrow(/^not JSON$/);
  });
  it("stops reading an answer that is too large", async () => {
    using app = await answering(200, {}, 0, `[${"{},".repeat(400_000)}{}]`);
    await expect(requestWithin(5_000)(app.url)).rejects.toThrow("too large");
  });
  it("reports an app that is not there", async () => {
    await expect(requestWithin(2_000)("http://127.0.0.1:1")).rejects.toThrow(
      "Can't connect",
    );
  });
});

describe("an app with its own certificate", () => {
  let dir: string;
  let url: string;
  let server: ReturnType<typeof createTlsServer>;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "kubepage-tls-"));
    const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")];
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-nodes",
        "-subj",
        "/CN=localhost",
        "-days",
        "1",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore" },
    );
    server = createTlsServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (_, response) => response.end("[1]"),
    );
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    url = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server?.close();
    rmSync(dir, { recursive: true });
  });

  it("is refused unless the Tile allows it, so a key can't go to an impostor", async () => {
    await expect(requestWithin(2_000)(url)).rejects.toThrow(
      "The TLS certificate is not trusted",
    );
    expect(
      await requestWithin(2_000)(url, { insecureSkipVerify: true }),
    ).toEqual([1]);
  });
  it("is down for a monitor, which says why, unless the Tile allows it", async () => {
    expect(await checkAddress({ url })).toEqual({ up: false, untrusted: true });
    expect(await checkAddress({ url, insecureSkipVerify: true })).toMatchObject(
      { up: true },
    );
  });
});

describe("TrueNAS", () => {
  describe("with a username", () => {
    const read = (username: string) =>
      resolve(
        { truenas: { ...all(mock.url).truenas, username } },
        secretFor("truenas"),
      )?.read?.(request);
    it("signs in as that user", async () => {
      expect(await read("kubepage")).toEqual([
        { percent: 7.5 },
        { seconds: 777_600 },
        1,
      ]);
    });
    it("shows that the key is not that user's", async () => {
      await expect(read("root")).rejects.toThrow(
        "The key or password was refused",
      );
    });
  });

  /** Lets the key in and answers any other method with what `reply` gives. */
  const answering = async (
    reply: (id: number) => string | undefined,
    login: object = { result: true },
  ) => {
    const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise((resolve) => server.once("listening", resolve));
    server.on("connection", (socket) =>
      socket.on("message", (data) => {
        const { id } = JSON.parse(String(data));
        const answer = id === 0 ? JSON.stringify({ id, ...login }) : reply(id);
        if (answer === undefined) socket.close();
        else socket.send(answer);
      }),
    );
    return {
      url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`,
      [Symbol.dispose]: () => void server.close(),
    };
  };
  const event = JSON.stringify({ method: "collection_update" });

  it.each([
    ["closes the connection", () => undefined, "The connection was closed"],
    [
      "does not let the key read this",
      (id: number) => JSON.stringify({ id, error: { message: "no role" } }),
      "The key may not read this",
    ],
    ["answers with something else", () => "<html>", "not JSON"],
  ])("%s", async (_, reply, message) => {
    using nas = await answering(reply);
    await expect(callTrueNas(nas.url, "key", ["system.info"])).rejects.toThrow(
      message,
    );
  });
  it.each([
    [
      "no longer knows the sign-in without a username",
      { error: { code: -32601, message: "Method does not exist" } },
      "This TrueNAS version needs the username too",
    ],
    [
      "says that the key has expired",
      { result: { response_type: "EXPIRED" } },
      "The key has expired",
    ],
    [
      "is the standby half of a pair",
      { result: { response_type: "REDIRECT", urls: ["https://other"] } },
      "Redirected elsewhere, check the url",
    ],
    [
      "gives no answer to the sign-in",
      { result: null },
      "The key or password was refused",
    ],
  ])("%s", async (_, login, message) => {
    using nas = await answering(() => undefined, login);
    await expect(callTrueNas(nas.url, "key", ["system.info"])).rejects.toThrow(
      message,
    );
  });
  it.each(["null", "[]", "1"])(
    "sends %s, which must not stop the server",
    async (text) => {
      using nas = await answering(() => text);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const answer = expect(
        callTrueNas(nas.url, "key", ["system.info"]),
      ).rejects.toThrow("No answer within 10 seconds");
      await vi.advanceTimersByTimeAsync(10_000);
      await answer;
      vi.useRealTimers();
    },
  );
  it("quotes the key in an error, which must not reach the log", async () => {
    using nas = await answering((id) =>
      JSON.stringify({ id, error: { code: -32001, message: "bad key abc" } }),
    );
    const error = await callTrueNas(nas.url, "abc", ["system.info"]).catch(
      (error) => error,
    );
    expect(error.message).toBe("The key may not read this");
    expect(String(error.cause)).toBe("Error: error code -32001");
  });
  it("never stops sending events", async () => {
    const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise((resolve) => server.once("listening", resolve));
    const event = JSON.stringify({ fields: "x".repeat(400 * 1024) });
    server.on("connection", (socket) => {
      for (let sent = 0; sent < 3; sent++) socket.send(event);
    });
    const { port } = server.address() as AddressInfo;
    await expect(
      callTrueNas(`ws://127.0.0.1:${port}`, "key", ["system.info"]),
    ).rejects.toThrow("The answer is too large");
    server.close();
  });
  it("answers something that was not asked", async () => {
    using nas = await answering((id) =>
      id === 1 ? JSON.stringify({ id: 7, result: "other" }) : undefined,
    );
    await expect(
      callTrueNas(nas.url, "key", ["system.info", "alert.list"]),
    ).rejects.toThrow("The connection was closed");
  });
  it("is not there", async () => {
    await expect(
      callTrueNas("ws://127.0.0.1:1", "key", ["system.info"]),
    ).rejects.toThrow("Can't connect");
  });
  it("does not answer", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    using nas = await answering(() => event);
    const answer = expect(
      callTrueNas(nas.url, "key", ["system.info"]),
    ).rejects.toThrow("No answer within 10 seconds");
    await vi.advanceTimersByTimeAsync(10_000);
    await answer;
    vi.useRealTimers();
  });
});

describe("a monitor", () => {
  const answering = async (
    answer: (method: string) => number,
    headDelay = 0,
  ) => {
    const server = createServer((request, response) => {
      const { method = "" } = request;
      setTimeout(
        () => response.writeHead(answer(method)).end(),
        method === "HEAD" ? headDelay : 0,
      );
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { url, [Symbol.dispose]: () => void server.close() };
  };

  it.each([
    [200, true],
    [302, true],
    [400, true],
    [401, true],
    [403, true],
    [404, false],
    [429, true],
    [503, false],
  ])("HTTP %i", async (status, up) => {
    using site = await answering(() => status);
    expect(await checkAddress({ url: site.url })).toEqual({
      up,
      milliseconds: expect.any(Number),
    });
  });
  it.each([
    [404, true],
    [200, false],
    [500, true],
    [503, true],
    [505, false],
  ])("HTTP %i with codes of its own", async (status, up) => {
    using site = await answering(() => status);
    expect(
      await checkAddress({ url: site.url, upCodes: [404, "500-504"] }),
    ).toMatchObject({ up });
  });
  it("asks again for a site that does not know HEAD", async () => {
    using site = await answering((method) => (method === "HEAD" ? 405 : 200));
    expect(await checkAddress({ url: site.url })).toMatchObject({ up: true });
  });
  it("reports only the time of the request that counted", async () => {
    using site = await answering(
      (method) => (method === "HEAD" ? 405 : 200),
      300,
    );
    const { milliseconds } = await checkAddress({ url: site.url });
    expect(milliseconds).toBeLessThan(200);
  });
  it("is down when nothing is there", async () => {
    expect(await checkAddress({ url: "http://127.0.0.1:1" })).toEqual({
      up: false,
    });
  });
});

describe("search suggestions", () => {
  const url = "http://search/?q=";
  it("come from the address in the Dashboard, with the words escaped", async () => {
    const ask = vi.fn(async () => ["a&b", ["a&b c", 1, "a&b d"]]);
    expect(await suggest(url, "a&b", () => ask as Request)).toEqual([
      "a&b c",
      "a&b d",
    ]);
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
    await Promise.all(
      Array.from({ length: 50 }, () => suggest(url, "a", () => ask as Request)),
    );
    expect(ask).toHaveBeenCalledTimes(10);
    expect(await suggest(url, "a", () => ask as Request)).toEqual(["a b"]);
  });
});

describe("the permission to list ExternalSecrets", () => {
  const resolveWith = (allowed: boolean | undefined, widget: Widget) =>
    resolveWidget(
      {
        metadata: { name: "app", namespace: "apps" },
        spec: { group: "A", widget },
      },
      () => ({ data: { token: "x" } }),
      externalSecrets,
      () => allowed,
    );
  const { externalSecrets: widget, mealie } = all("http://app");
  it("is waited for", () => {
    const resolved = resolveWith(undefined, { externalSecrets: widget });
    expect([resolved?.read, resolved?.problem]).toEqual([undefined, undefined]);
  });
  it("is named when it is missing", () => {
    const resolved = resolveWith(false, { externalSecrets: widget });
    expect(resolved?.read).toBeUndefined();
    expect(resolved?.problem).toEqual({
      reason: "ExternalSecretsForbidden",
      message: expect.stringContaining("listExternalSecrets: true"),
    });
  });
  it("does not matter to other widgets", () => {
    expect(resolveWith(false, { mealie })?.problem).toBeUndefined();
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
  it.each(["constructor", "__proto__", "toString"])(
    "is not searched for what every object has, such as %s",
    (key) => {
      const widget = {
        mealie: { ...mealie, apiKeySecretRef: { name: "app", key } },
      };
      expect(resolve(widget, { data: { other: "x" } })?.problem?.reason).toBe(
        "SecretKeyNotFound",
      );
    },
  );
  it("is in the Tile's namespace unless the Tile names another", () => {
    const readSecret = vi.fn((namespace: string, _: string) => ({
      data: { token: namespace, username: "a", password: "b" },
    }));
    const read = (widget: Widget) => {
      resolveWidget(
        {
          metadata: { name: "app", namespace: "apps" },
          spec: { group: "A", widget },
        },
        readSecret,
        externalSecrets,
        () => true,
      );
      return readSecret.mock.lastCall;
    };
    const { grafana } = all("http://app");
    expect(read({ mealie })).toEqual(["apps", "app"]);
    expect(
      read({
        mealie: {
          ...mealie,
          apiKeySecretRef: { ...apiKeySecretRef, namespace: "keys" },
        },
      }),
    ).toEqual(["keys", "app"]);
    expect(read({ grafana })).toEqual(["apps", "app"]);
    expect(
      read({
        grafana: {
          ...grafana,
          credentialsSecretRef: { name: "app", namespace: "keys" },
        },
      }),
    ).toEqual(["keys", "app"]);
  });
  it("is not needed where it is optional", () => {
    expect(
      resolve({ stash: { url: "http://stash" } }, undefined)?.read,
    ).toBeDefined();
  });
});

describe("Poller", () => {
  afterEach(() => void vi.useRealTimers());
  const widget = (fingerprint: string, read: () => Promise<number[]>) => ({
    labels: ["A"],
    fingerprint,
    read,
  });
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
    poller.update(
      new Map([["a", { fingerprint: "1", read, interval: 900_000 }]]),
    );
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
    poller.update(
      new Map([
        [
          "a",
          widget("old", () => new Promise((resolve) => (finishOld = resolve))),
        ],
      ]),
    );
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
      new Map([
        [
          "a",
          widget("1", async () => Promise.reject(new Error("secret detail"))),
        ],
      ]),
    );
    await settle();
    expect(poller.states).toEqual({ a: { error: "Unexpected answer" } });
    poller.pause();
    output.mockRestore();
  });
});
