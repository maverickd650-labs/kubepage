import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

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
      "/api/households/statistics": { totalRecipes: 412, totalUsers: 2, totalCategories: 18, totalTags: 64, totalTools: 9 },
    },
  },
  linkwarden: {
    auth: ["authorization", "Bearer linkwarden-key"],
    paths: {
      "/api/v1/collections": { response: [{ id: 1, _count: { links: 1200 } }, { id: 2, _count: { links: 34 } }] },
      "/api/v1/tags": ({ url }: { url: URL }) =>
        url.searchParams.get("cursor") === "50"
          ? { data: { tags: Array.from({ length: 7 }, (_, id) => ({ id })), nextCursor: null } }
          : { data: { tags: Array.from({ length: 50 }, (_, id) => ({ id })), nextCursor: 50 } },
    },
  },
  paperlessngx: {
    auth: ["authorization", "Token paperlessngx-key"],
    paths: { "/api/statistics/": { documents_total: 1893, documents_inbox: 3, inbox_tag: 1, character_count: 1 } },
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
      "/library/sections/1/all": { MediaContainer: { size: 0, totalSize: 800 } },
      "/library/sections/2/all": { MediaContainer: { size: 0, totalSize: 42 } },
      "/library/sections/3/all": { MediaContainer: { size: 0, totalSize: 97 } },
      "/library/sections/4/all": ({ url }: { url: URL }) => ({
        MediaContainer: { size: 0, totalSize: url.searchParams.get("type") === "9" ? 310 : 85 },
      }),
    },
  },
  stash: {
    auth: ["apikey", "stash-key"],
    paths: {
      "/graphql": ({ body }: { body: string }) => {
        const stats = { scene_count: 2100, image_count: 15000, gallery_count: 120, performer_count: 340 };
        const asked = JSON.parse(body).query.match(/\w+_count/g) as (keyof typeof stats)[];
        return { data: { stats: Object.fromEntries(asked.map((name) => [name, stats[name]])) } };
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
  grafana: {
    auth: ["authorization", `Basic ${Buffer.from("admin:grafana-password").toString("base64")}`],
    paths: {
      "/api/admin/stats": { dashboards: 57, datasources: 4, alerts: 23, users: 2 },
      "/api/alertmanager/grafana/api/v2/alerts": [{ status: { state: "active" } }],
      "/api/alertmanager/alertmanager/api/v2/alerts": [{ status: { state: "active" } }, { status: { state: "active" } }],
    },
  },
  unifi: {
    auth: ["x-api-key", "unifi-key"],
    paths: {
      "/proxy/network/api/s/default/stat/health": {
        meta: { rc: "ok" },
        data: [
          { subsystem: "wlan", num_user: 31, num_adopted: 3, status: "ok" },
          { subsystem: "wan", status: "ok", "gw_system-stats": { cpu: "3", mem: "60", uptime: "1036800" } },
          { subsystem: "www", status: "ok", uptime: 86400 },
          { subsystem: "lan", num_user: 12, num_adopted: 4, status: "ok" },
        ],
      },
    },
  },
  cloudflared: {
    auth: ["authorization", "Bearer cloudflared-key"],
    paths: {
      "/client/v4/accounts/0123456789abcdef0123456789abcdef/cfd_tunnel/01234567-89ab-cdef-0123-456789abcdef": () => ({
        success: true,
        errors: [],
        messages: [],
        result: { name: "home", status: "healthy", conns_active_at: new Date(Date.now() - 7_200_000).toISOString() },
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
};

/** Serves every mock app, each under its own name: http://127.0.0.1:port/mealie and so on. */
export async function startMockApps(port = 0): Promise<{ url: string; server: Server }> {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://mock");
    const [, name = ""] = url.pathname.split("/");
    const app = mockApps[name];
    const answer = app?.paths[url.pathname.slice(name.length + 1)];
    const body = await text(request);
    const allowed = !app?.auth || request.headers[app.auth[0]] === app.auth[1];
    const status = answer === undefined ? 404 : allowed ? 200 : 401;
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(status === 200 ? (typeof answer === "function" ? answer({ url, body }) : answer) : {}));
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}

async function text(request: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body;
}
