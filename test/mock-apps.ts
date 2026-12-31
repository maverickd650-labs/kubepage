import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";

type Answer = unknown | ((request: { url: URL; body: string }) => unknown);

interface MockApp {
  /** The header the app wants, exactly as it wants it. */
  auth?: [name: string, value: string];
  /** Answers by path. Written from each app's own source or API documentation. */
  paths: Record<string, Answer>;
}

export const mockApps: Record<string, MockApp> = {
  mealie: {
    auth: ["authorization", "Bearer mealie-key"],
    paths: {
      "/api/households/statistics": {
        totalRecipes: 412,
        totalUsers: 2,
        totalCategories: 18,
        totalTags: 64,
        totalTools: 9,
      },
    },
  },
  linkwarden: {
    auth: ["authorization", "Bearer linkwarden-key"],
    paths: {
      "/api/v1/collections": {
        response: [
          { id: 1, _count: { links: 1200 } },
          { id: 2, _count: { links: 34 } },
        ],
      },
      "/api/v1/tags": ({ url }: { url: URL }) =>
        url.searchParams.get("cursor") === "50"
          ? {
              data: {
                tags: Array.from({ length: 7 }, (_, id) => ({ id })),
                nextCursor: null,
              },
            }
          : {
              data: {
                tags: Array.from({ length: 50 }, (_, id) => ({ id })),
                nextCursor: 50,
              },
            },
    },
  },
  paperlessngx: {
    auth: ["authorization", "Token paperlessngx-key"],
    paths: {
      "/api/statistics/": {
        documents_total: 1893,
        documents_inbox: 3,
        inbox_tag: 1,
        character_count: 1,
      },
    },
  },
  plex: {
    auth: ["x-plex-token", "plex-key"],
    paths: {
      "/status/sessions": { MediaContainer: { size: 1, Metadata: [{}] } },
      "/library/sections": {
        MediaContainer: {
          size: 4,
          Directory: [
            { key: "1", type: "movie" },
            { key: "2", type: "movie" },
            { key: "3", type: "show" },
            { key: "4", type: "artist" },
          ],
        },
      },
      "/library/sections/1/all": {
        MediaContainer: { size: 0, totalSize: 800 },
      },
      "/library/sections/2/all": { MediaContainer: { size: 0, totalSize: 42 } },
      "/library/sections/3/all": { MediaContainer: { size: 0, totalSize: 97 } },
      "/library/sections/4/all": ({ url }: { url: URL }) => ({
        MediaContainer: {
          size: 0,
          totalSize: url.searchParams.get("type") === "9" ? 310 : 85,
        },
      }),
    },
  },
  stash: {
    auth: ["apikey", "stash-key"],
    paths: {
      "/graphql": ({ body }: { body: string }) => {
        const stats = {
          scene_count: 2100,
          image_count: 15000,
          gallery_count: 120,
          performer_count: 340,
          scenes_size: 4.2e12,
          scenes_duration: 3_100_000,
        };
        const asked = JSON.parse(body).query.match(
          /\w+_\w+/g,
        ) as (keyof typeof stats)[];
        return {
          data: {
            stats: Object.fromEntries(asked.map((name) => [name, stats[name]])),
          },
        };
      },
    },
  },
  filebrowser: {
    auth: ["authorization", "Bearer filebrowser-key"],
    paths: {
      "/api/settings/sources": {
        media: { name: "media", used: 5e11, usedAlt: 6e12, total: 8e12 },
        documents: { name: "documents", used: 1e9, usedAlt: 1e12, total: 2e12 },
      },
    },
  },
  pocketid: {
    auth: ["x-api-key", "pocketid-key"],
    paths: {
      "/api/admin/users": {
        data: [{}],
        pagination: {
          totalPages: 5,
          totalItems: 5,
          currentPage: 1,
          itemsPerPage: 1,
        },
      },
      "/api/admin/user-groups": {
        data: [{}],
        pagination: {
          totalPages: 3,
          totalItems: 3,
          currentPage: 1,
          itemsPerPage: 1,
        },
      },
      "/api/admin/clients": {
        data: [{}],
        pagination: {
          totalPages: 14,
          totalItems: 14,
          currentPage: 1,
          itemsPerPage: 1,
        },
      },
      "/api/admin/audit-logs": ({ url }: { url: URL }) => {
        const day = Date.now() - Date.parse(url.searchParams.get("from") ?? "");
        const signIns =
          url.searchParams.getAll("filters[event]").join() ===
          "SIGN_IN,TOKEN_SIGN_IN,REMOTE_SIGN_IN";
        const totalItems =
          signIns && Math.abs(day - 86_400_000) < 60_000 ? 9 : 250;
        return {
          data: [{}],
          pagination: {
            totalPages: totalItems,
            totalItems,
            currentPage: 1,
            itemsPerPage: 1,
          },
        };
      },
    },
  },
  grafana: {
    auth: [
      "authorization",
      `Basic ${Buffer.from("admin:grafana-password").toString("base64")}`,
    ],
    paths: {
      "/api/admin/stats": {
        dashboards: 57,
        datasources: 4,
        alerts: 23,
        users: 2,
      },
      "/api/alertmanager/grafana/api/v2/alerts": [
        { status: { state: "active" } },
      ],
      "/api/alertmanager/alertmanager/api/v2/alerts": [
        { status: { state: "active" } },
        { status: { state: "active" } },
      ],
    },
  },
  unifi: {
    auth: ["x-api-key", "unifi-key"],
    paths: {
      "/proxy/network/api/s/default/stat/health": {
        meta: { rc: "ok" },
        data: [
          { subsystem: "wlan", num_user: 31, num_adopted: 3, status: "ok" },
          {
            subsystem: "wan",
            status: "ok",
            "gw_system-stats": { cpu: "3", mem: "60", uptime: "1036800" },
          },
          { subsystem: "www", status: "ok", uptime: 86400 },
          { subsystem: "lan", num_user: 12, num_adopted: 4, status: "ok" },
        ],
      },
    },
  },
  cloudflared: {
    auth: ["authorization", "Bearer cloudflared-key"],
    paths: {
      "/client/v4/accounts/0123456789abcdef0123456789abcdef/cfd_tunnel/01234567-89ab-cdef-0123-456789abcdef":
        () => ({
          success: true,
          errors: [],
          messages: [],
          result: {
            name: "home",
            status: "healthy",
            conns_active_at: new Date(Date.now() - 7_200_000).toISOString(),
          },
        }),
    },
  },
  prometheus: {
    paths: {
      "/api/v1/query": ({ url }: { url: URL }) =>
        url.searchParams.get("query") === 'count_values("up", up)' && {
          status: "success",
          data: {
            resultType: "vector",
            result: [
              { metric: { up: "1" }, value: [1766750000, "148"] },
              { metric: { up: "0" }, value: [1766750000, "2"] },
            ],
          },
        },
    },
  },
  homeassistant: {
    auth: ["authorization", "Bearer homeassistant-key"],
    paths: {
      "/api/template": [
        [2, 3],
        [4, 21],
        [7, 12],
      ],
    },
  },
  truenas: { paths: {} },
  prometheusQuery: {
    paths: {
      "/api/v1/query": ({ url }: { url: URL }) => {
        const answers: Record<string, unknown> = {
          "count(up)": {
            resultType: "vector",
            result: [{ metric: {}, value: [1766750000, "148"] }],
          },
          "scalar(cpu)": {
            resultType: "scalar",
            result: [1766750000, "12.34"],
          },
          free_bytes: {
            resultType: "vector",
            result: [{ metric: {}, value: [1766750000, "3e12"] }],
          },
          nothing: { resultType: "vector", result: [] },
          up: {
            resultType: "vector",
            result: [
              { metric: { job: "a" }, value: [1766750000, "1"] },
              { metric: { job: "b" }, value: [1766750000, "1"] },
            ],
          },
        };
        return {
          status: "success",
          data: answers[url.searchParams.get("query") ?? ""],
        };
      },
    },
  },
  renovateOperator: {
    paths: {
      "/api/v1/renovatejobs": [
        {
          name: "apps",
          namespace: "default",
          projects: [
            {
              name: "example/one",
              status: "completed",
              prActivity: {
                automerged: 5,
                created: 1,
                updated: 2,
                needsApproval: 4,
                unchanged: 3,
              },
            },
            { name: "example/two", status: "failed" },
          ],
        },
        {
          name: "cluster",
          namespace: "default",
          projects: [
            {
              name: "example/three",
              status: "running",
              prActivity: {
                automerged: 0,
                created: 0,
                updated: 0,
                needsApproval: 1,
                unchanged: 2,
              },
            },
          ],
        },
      ],
    },
  },
  alertmanager: {
    paths: {
      "/api/v2/alerts": ({ url }: { url: URL }) =>
        [
          { severity: "critical" },
          { severity: "warning" },
          { severity: "warning" },
          {},
          { severity: "critical", silencedBy: ["silence"] },
          { severity: "warning", inhibitedBy: ["alert"] },
          { severity: "none" },
        ]
          .filter(
            ({ severity, inhibitedBy }) =>
              !(inhibitedBy && url.searchParams.get("inhibited") === "false") &&
              !(
                severity === "none" &&
                url.searchParams.get("filter") === 'severity!="none"'
              ),
          )
          .map(({ severity, silencedBy = [], inhibitedBy = [] }) => ({
            labels: { alertname: "Example", ...(severity && { severity }) },
            status: {
              state:
                silencedBy.length + inhibitedBy.length > 0
                  ? "suppressed"
                  : "active",
              silencedBy,
              inhibitedBy,
              mutedBy: [],
            },
          })),
    },
  },
  garage: {
    auth: ["authorization", "Bearer garage-key"],
    paths: {
      "/v2/GetClusterStatistics": {
        freeform: "Storage nodes:\n",
        dataAvail: 8e12,
        metadataAvail: 1e11,
        incompleteAvailInfo: false,
        bucketCount: 6,
        totalObjectCount: 48_210,
        totalObjectBytes: 3e11,
      },
    },
  },
  smtp2go: {
    auth: ["x-smtp2go-api-key", "smtp2go-key"],
    paths: {
      "/v3/stats/email_cycle": {
        request_id: "aa253464-0bd0-467a-b24b-6159dcd7be60",
        data: {
          cycle_start: "2026-12-01T00:00:00+00:00",
          cycle_end: "2026-12-31T23:59:59+00:00",
          cycle_used: 214,
          cycle_remaining: 786,
          cycle_max: 1000,
        },
      },
    },
  },
};

/** TrueNAS answers over a WebSocket. */
const trueNasAnswers: Record<string, unknown> = {
  "system.info": {
    hostname: "nas",
    cores: 8,
    loadavg: [0.6, 0.5, 0.4],
    uptime_seconds: 777_600,
  },
  "alert.list": [
    { level: "WARNING", dismissed: false },
    { level: "INFO", dismissed: true },
  ],
};

const signedIn = (result: unknown) =>
  result === true ||
  (result as { response_type?: string })?.response_type === "SUCCESS";

function answerTrueNas(message: string, allowed: boolean) {
  const { id, method, params } = JSON.parse(message);
  if (method === "auth.login_with_api_key")
    return { jsonrpc: "2.0", id, result: params[0] === "truenas-key" };
  if (method === "auth.login_ex") {
    const [{ mechanism, username, api_key }] = params;
    const right =
      mechanism === "API_KEY_PLAIN" &&
      username === "kubepage" &&
      api_key === "truenas-key";
    const result = { response_type: right ? "SUCCESS" : "AUTH_ERR" };
    return { jsonrpc: "2.0", id, result };
  }
  if (allowed && method in trueNasAnswers)
    return { jsonrpc: "2.0", id, result: trueNasAnswers[method] };
  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32001, message: "Method call error" },
  };
}

/** Serves every mock app, each under its own name: http://127.0.0.1:port/mealie and so on. */
export async function startMockApps(
  port = 0,
): Promise<{ url: string; server: Server }> {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://mock");
    const [, name = ""] = url.pathname.split("/");
    const app = mockApps[name];
    const answer = app?.paths[url.pathname.slice(name.length + 1)];
    const body = await text(request);
    const allowed = !app?.auth || request.headers[app.auth[0]] === app.auth[1];
    const status = answer === undefined ? 404 : allowed ? 200 : 401;
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify(
        status === 200
          ? typeof answer === "function"
            ? answer({ url, body })
            : answer
          : {},
      ),
    );
  });
  new WebSocketServer({ server, path: "/truenas/api/current" }).on(
    "connection",
    (socket) => {
      let allowed = false;
      socket.on("message", (data) => {
        const answer = answerTrueNas(String(data), allowed);
        allowed ||= signedIn(answer.result);
        socket.send(JSON.stringify(answer));
      });
    },
  );
  await new Promise<void>((resolve) =>
    server.listen(port, "127.0.0.1", resolve),
  );
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    server,
  };
}

async function text(request: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body;
}
