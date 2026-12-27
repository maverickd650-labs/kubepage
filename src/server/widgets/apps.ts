import type { TileSpec } from "../../shared/crds.gen";
import type { WidgetValue } from "../../shared/page";
import { type Request, WidgetError } from "./request";

type Options = Required<NonNullable<TileSpec["widget"]>>;

export interface Secrets {
  /** From apiKeySecretRef. Empty when the Tile has none. */
  key: string;
  /** From credentialsSecretRef. */
  username: string;
  password: string;
}

export interface App<O> {
  /** Shown under the values, in the same order. */
  labels: string[];
  read(options: O, secrets: Secrets, request: Request): Promise<WidgetValue[]>;
}

/** How to read each app that a Tile's widget can name. */
export const apps: { [Name in keyof Options]: App<Options[Name]> } = {
  mealie: {
    labels: ["Recipes", "Users", "Categories", "Tags"],
    async read({ url }, { key }, request) {
      const stats = await request(at(url, "/api/households/statistics"), bearer(key));
      return [stats.totalRecipes, stats.totalUsers, stats.totalCategories, stats.totalTags].map(number);
    },
  },

  linkwarden: {
    labels: ["Links", "Collections", "Tags"],
    async read({ url }, { key }, request) {
      const countTags = async () => {
        let count = 0;
        let cursor: unknown;
        // 50 at a time. The limit only guards against a cursor that never ends.
        for (let page = 0; page < 100; page++) {
          const query = cursor === undefined ? "" : `?cursor=${encodeURIComponent(String(cursor))}`;
          const { data } = await request(at(url, `/api/v1/tags${query}`), bearer(key));
          count += number(data.tags.length);
          if (data.nextCursor == null) break;
          cursor = data.nextCursor;
        }
        return count;
      };
      const [{ response: collections }, tags] = await Promise.all([
        request(at(url, "/api/v1/collections"), bearer(key)),
        countTags(),
      ]);
      return [sum(collections.map((collection: any) => collection._count.links)), number(collections.length), tags];
    },
  },

  paperlessngx: {
    labels: ["Inbox", "Total"],
    async read({ url }, { key }, request) {
      const stats = await request(at(url, "/api/statistics/"), { headers: { Authorization: `Token ${key}` } });
      // There is no inbox count until a tag is marked as the inbox tag.
      return [stats.documents_inbox == null ? null : number(stats.documents_inbox), number(stats.documents_total)];
    },
  },

  plex: {
    labels: ["Streams", "Movies", "TV shows", "Albums"],
    async read({ url }, { key }, request) {
      const get = async (path: string) =>
        (await request(at(url, path), { headers: { "X-Plex-Token": key } })).MediaContainer;
      const [sessions, sections] = await Promise.all([get("/status/sessions"), get("/library/sections")]);
      const count = async (type: string, query = "") =>
        sum(
          await Promise.all(
            (sections.Directory ?? [])
              .filter((section: any) => section.type === type)
              .map(async (section: any) => {
                // Asks for no items, only how many there are.
                const page = `X-Plex-Container-Start=0&X-Plex-Container-Size=0${query}`;
                return (await get(`/library/sections/${encodeURIComponent(section.key)}/all?${page}`)).totalSize;
              }),
          ),
        );
      const album = "&type=9";
      return [
        number(sessions.size),
        ...(await Promise.all([count("movie"), count("show"), count("artist", album)])),
      ];
    },
  },

  stash: {
    labels: ["Scenes", "Images", "Galleries", "Performers"],
    async read({ url }, { key }, request) {
      const { data } = await request(at(url, "/graphql"), {
        headers: key ? { ApiKey: key } : {},
        body: { query: "{ stats { scene_count image_count gallery_count performer_count } }" },
      });
      const { stats } = data;
      return [stats.scene_count, stats.image_count, stats.gallery_count, stats.performer_count].map(number);
    },
  },

  filebrowser: {
    labels: ["Available", "Used", "Total"],
    async read({ url, source }, { key }, request) {
      const all = await request(at(url, "/api/settings/sources"), bearer(key));
      if (source !== undefined && !Object.hasOwn(all, source)) throw new WidgetError("The key can't see that source");
      const sources: any[] = source === undefined ? Object.values(all) : [all[source]];
      // "used" would be the size of the indexed files, not of everything on the disk.
      const used = sum(sources.map(({ usedAlt }) => usedAlt));
      const total = sum(sources.map(({ total }) => total));
      return [total - used, used, total].map((bytes) => ({ bytes }));
    },
  },

  grafana: {
    labels: ["Dashboards", "Data sources", "Alert rules", "Firing"],
    async read({ url, alertmanager = "grafana" }, { username, password }, request) {
      const credentials = Buffer.from(`${username}:${password}`).toString("base64");
      const headers = { Authorization: `Basic ${credentials}` };
      const firing = "active=true&silenced=false&inhibited=false";
      const [stats, alerts] = await Promise.all([
        request(at(url, "/api/admin/stats"), { headers }),
        request(at(url, `/api/alertmanager/${alertmanager}/api/v2/alerts?${firing}`), { headers }),
      ]);
      return [stats.dashboards, stats.datasources, stats.alerts, alerts.length].map(number);
    },
  },

  unifi: {
    labels: ["Uptime", "WAN", "LAN users", "WLAN users"],
    async read({ url, site = "default", insecureSkipVerify }, { key }, request) {
      const { data } = await request(at(url, `/proxy/network/api/s/${site}/stat/health`), {
        headers: { "X-API-KEY": key },
        insecureSkipVerify,
      });
      const part = (name: string) => data.find(({ subsystem }: any) => subsystem === name) ?? {};
      const wan = part("wan");
      // A console without a gateway has no uptime or internet connection to report.
      const uptime = wan["gw_system-stats"]?.uptime;
      return [
        uptime == null ? null : { seconds: number(Number(uptime)) },
        wan.status === undefined || wan.status === "unknown" ? null : wan.status === "ok" ? "Up" : "Down",
        number(part("lan").num_user ?? 0),
        number(part("wlan").num_user ?? 0),
      ];
    },
  },

  cloudflared: {
    labels: ["Status", "Connected for"],
    async read({ accountId, tunnelId }, { key }, request) {
      const { result } = await request(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/cfd_tunnel/${tunnelId}`,
        bearer(key),
      );
      const status = { healthy: "Healthy", degraded: "Degraded", down: "Down", inactive: "Inactive" }[
        result.status as string
      ];
      if (!status) throw new Error(`unknown status ${result.status}`);
      const connected = Date.parse(result.conns_active_at ?? "");
      return [status, Number.isNaN(connected) ? null : { seconds: Math.max(0, (Date.now() - connected) / 1000) }];
    },
  },

  prometheus: {
    labels: ["Targets up", "Targets down", "Targets total"],
    async read({ url }, _, request) {
      // The list of targets would say the same, but runs to megabytes in a cluster.
      const query = encodeURIComponent('count_values("up", up)');
      const { data } = await request(at(url, `/api/v1/query?query=${query}`));
      const count = (up: string) =>
        sum(data.result.filter(({ metric }: any) => metric.up === up).map(({ value }: any) => Number(value[1])));
      return [count("1"), count("0"), count("1") + count("0")];
    },
  },
};

const at = (url: string, path: string) => url.replace(/\/+$/, "") + path;
const bearer = (key: string) => ({ headers: { Authorization: `Bearer ${key}` } });

function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("expected a number");
  return value;
}

function sum(values: unknown[]): number {
  return values.map(number).reduce((total, value) => total + value, 0);
}
