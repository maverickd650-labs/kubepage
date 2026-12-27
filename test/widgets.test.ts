import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { WebSocketServer } from "ws";
import type { Secret } from "../src/server/secrets";
import { suggest } from "../src/server/suggestions";
import { Infisical } from "../src/server/widgets/infisical";
import { checkAddress } from "../src/server/widgets/monitor";
import { Poller } from "../src/server/widgets/poller";
import {
  RefusedError,
  type Request,
  requestWithin,
  WidgetError,
} from "../src/server/widgets/request";
import { resolveWidget } from "../src/server/widgets/resolve";
import { callTrueNas } from "../src/server/widgets/truenas";
import type { TileSpec } from "../src/shared/crds.gen";
import { mockApps, startMockApps } from "./mock-apps";

let mock: Awaited<ReturnType<typeof startMockApps>>;
beforeAll(async () => {
  mock = await startMockApps();
});
afterAll(() => void mock.server.close());

const cloudflare = "https://api.cloudflare.com/";
const request: Request = (url, options) =>
  requestWithin(2_000)(
    url.startsWith(cloudflare)
      ? url.replace(cloudflare, `${mock.url}/cloudflared/`)
      : url,
    options,
  );

type Widget = NonNullable<TileSpec["widget"]>;
const resolve = (
  widget: Widget,
  secret: Secret | undefined,
  infisical?: Infisical,
) =>
  resolveWidget(
    {
      metadata: { name: "app", namespace: "apps" },
      spec: { group: "A", widget },
    },
    () => secret,
    infisical,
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
  infisical: {},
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
  ])("%s", async (name, values) => {
    expect(await read(name)).toEqual(values);
    expect(
      resolve({ [name]: all("http://x")[name] }, secretFor(name))?.labels,
    ).toHaveLength(values.length);
  });

  it("covers every widget a Tile can have", () => {
    expect(Object.keys(mockApps)).toEqual(Object.keys(all("")));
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

  it("does not pick one of several answers to a Prometheus query", async () => {
    await expect(
      read("prometheusQuery", { queries: [{ label: "Up", query: "up" }] }),
    ).rejects.toThrow("more than one number");
  });

  it.each(
    Object.keys(mockApps).filter(
      (name) => !name.startsWith("prometheus") && name !== "infisical",
    ) as (keyof Widget)[],
  )("%s says when its key is refused", async (name) => {
    const wrong = {
      data: { token: "wrong", username: "admin", password: "wrong" },
    };
    await expect(read(name, {}, wrong)).rejects.toThrow(
      "The key or password was refused",
    );
  });

  // TrueNAS does not answer over HTTP, and Infisical needs a login. They have their own tests below.
  it.each(
    Object.keys(mockApps).filter(
      (name) => !["truenas", "infisical"].includes(name),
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

describe("Infisical", () => {
  const dir = mkdtempSync(join(tmpdir(), "kubepage-"));
  const tokenFile = join(dir, "token");
  beforeEach(() => writeFileSync(tokenFile, "jwt-1\n"));
  afterEach(() => void vi.useRealTimers());
  afterAll(() => rmSync(dir, { recursive: true }));

  const secret = (secretPath: string, daysAgo: number) => ({
    secretPath,
    updatedAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
  });
  const secrets: Record<string, unknown[]> = {
    "cluster/prod": [
      secret("/", 90),
      secret("/homepage", 2),
      secret("/homepage", 31),
    ],
    "media/prod": [secret("/plex", 29), secret("/", 400)],
  };
  const projects = [
    { id: "cluster", environments: [{ slug: "dev" }, { slug: "prod" }] },
    { id: "media", environments: [{ slug: "prod" }] },
  ];
  /** Accepts the tokens it gave out, unless they are in `revoked`. */
  const setUp = (answers: Record<string, unknown> = {}) => {
    const logins: unknown[] = [];
    const revoked = new Set<string>();
    const asked: URL[] = [];
    const ask: Request = async (address, { headers, body } = {}) => {
      const url = new URL(address);
      asked.push(url);
      const answer = answers[url.pathname];
      if (answer instanceof Error) throw answer;
      if (answer) return answer;
      if (url.pathname === "/api/v1/auth/kubernetes-auth/login") {
        logins.push(body);
        return { accessToken: `access-${logins.length}`, expiresIn: 1000 };
      }
      const token = headers?.Authorization?.replace("Bearer ", "") ?? "";
      if (!token.startsWith("access-") || revoked.has(token))
        throw new RefusedError("refused");
      if (url.pathname === "/api/v1/projects") return { projects };
      const { projectId, environment } = Object.fromEntries(url.searchParams);
      return { secrets: secrets[`${projectId}/${environment}`] ?? [] };
    };
    const infisical = new Infisical({
      url: "http://infisical",
      identityId: "id",
      tokenFile,
    });
    const widget = resolve({ infisical: {} }, undefined, infisical);
    return { read: () => widget?.read?.(ask), widget, logins, revoked, asked };
  };

  it("counts what the identity can see, without asking for values", async () => {
    const { read, widget, logins, asked } = setUp();
    expect(await read()).toEqual([2, 2, 5, 2]);
    expect(widget?.labels).toHaveLength(4);
    expect(logins).toEqual([{ identityId: "id", jwt: "jwt-1" }]);
    const lists = asked.filter(({ pathname }) => pathname.endsWith("/secrets"));
    expect(lists).toHaveLength(3);
    for (const { searchParams } of lists)
      expect(Object.fromEntries(searchParams)).toMatchObject({
        viewSecretValue: "false",
        expandSecretReferences: "false",
        recursive: "true",
      });
  });
  it("is read less often than the others", () => {
    expect(setUp().widget?.interval).toBe(300_000);
  });
  it("logs in again only when the access token is about to expire, with the current service account token", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { read, logins } = setUp();
    await read();
    vi.advanceTimersByTime(899_000);
    await read();
    expect(logins).toHaveLength(1);
    writeFileSync(tokenFile, "jwt-2");
    vi.advanceTimersByTime(2_000);
    await read();
    expect(logins).toEqual([
      { identityId: "id", jwt: "jwt-1" },
      { identityId: "id", jwt: "jwt-2" },
    ]);
  });
  it("logs in again when the access token was revoked", async () => {
    const { read, logins, revoked } = setUp();
    await read();
    revoked.add("access-1");
    expect(await read()).toEqual([2, 2, 5, 2]);
    expect(logins).toHaveLength(2);
  });
  it("does not log in again because the identity may not see the secrets", async () => {
    const { read, logins } = setUp({
      "/api/v4/secrets": new RefusedError("refused"),
    });
    await expect(read()).rejects.toThrow("refused");
    await expect(read()).rejects.toThrow("refused");
    expect(logins).toHaveLength(1);
  });
  it.each<[string, Record<string, unknown>, string]>([
    [
      "refuses the login",
      { "/api/v1/auth/kubernetes-auth/login": new RefusedError("refused") },
      "Infisical refused the login",
    ],
    [
      "can't be reached",
      {
        "/api/v1/auth/kubernetes-auth/login": new WidgetError("Can't connect"),
      },
      "Can't connect",
    ],
    [
      "answers a login with something else",
      { "/api/v1/auth/kubernetes-auth/login": { token: "x" } },
      "expected an access token",
    ],
    [
      "has more environments than kubepage should ask about",
      {
        "/api/v1/projects": {
          projects: [{ environments: Array(101).fill({ slug: "prod" }) }],
        },
      },
      "Too many environments",
    ],
    [
      "has secrets without a date",
      { "/api/v4/secrets": { secrets: [{ secretPath: "/" }] } },
      "expected a date",
    ],
  ])("says when it %s", async (_, answers, message) => {
    await expect(setUp(answers).read()).rejects.toThrow(message);
  });
  it("says when there is no service account token", async () => {
    rmSync(tokenFile);
    await expect(setUp().read()).rejects.toThrow(
      "There is no service account token to log in with",
    );
  });
  it("is a problem of the Tile when the installation has not set it up", () => {
    const widget = resolve({ infisical: {} }, undefined);
    expect(widget?.problem?.reason).toBe("InfisicalNotSetUp");
    expect(widget?.read).toBeUndefined();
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
  /** Lets the key in and answers any other method with what `reply` gives. */
  const answering = async (reply: (id: number) => string | undefined) => {
    const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise((resolve) => server.once("listening", resolve));
    server.on("connection", (socket) =>
      socket.on("message", (data) => {
        const { id } = JSON.parse(String(data));
        const answer =
          id === 0 ? JSON.stringify({ id, result: true }) : reply(id);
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
