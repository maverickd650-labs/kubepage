// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import type { TileSpec } from "../../shared/crds.gen";
import type { WidgetValue } from "../../shared/page";
import type { Infisical } from "./infisical";
import { type Request, WidgetError } from "./request";
import { callTrueNas } from "./truenas";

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
  labels: string[] | ((options: O) => string[]);
  read(
    options: O,
    secrets: Secrets,
    request: Request,
    /** Only there if the installation has set it up. */
    infisical?: Infisical,
  ): Promise<WidgetValue[]>;
  /** Milliseconds between reads, if not the usual 30 seconds. */
  interval?: number;
}

/** Each library takes a request of its own, so an answer that lists thousands could stop the server. */
const maxLibraries = 100;

/** The same for Infisical, which is asked about each environment of each project. */
const maxEnvironments = 100;

/** How to read each app that a Tile's widget can name. */
export const apps: { [Name in keyof Options]: App<Options[Name]> } = {
  mealie: {
    labels: ["Recipes", "Users", "Categories", "Tags"],
    async read({ url }, { key }, request) {
      const stats = await request(
        at(url, "/api/households/statistics"),
        bearer(key),
      );
      return [
        stats.totalRecipes,
        stats.totalUsers,
        stats.totalCategories,
        stats.totalTags,
      ].map(number);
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
          const query =
            cursor === undefined
              ? ""
              : `?cursor=${encodeURIComponent(String(cursor))}`;
          const { data } = await request(
            at(url, `/api/v1/tags${query}`),
            bearer(key),
          );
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
      return [
        sum(collections.map((collection: any) => collection._count.links)),
        number(collections.length),
        tags,
      ];
    },
  },

  paperlessngx: {
    labels: ["Inbox", "Total"],
    async read({ url }, { key }, request) {
      const stats = await request(at(url, "/api/statistics/"), {
        headers: { Authorization: `Token ${key}` },
      });
      // There is no inbox count until a tag is marked as the inbox tag.
      return [
        stats.documents_inbox == null ? null : number(stats.documents_inbox),
        number(stats.documents_total),
      ];
    },
  },

  plex: {
    labels: ["Streams", "Movies", "TV shows", "Albums"],
    async read({ url }, { key }, request) {
      const get = async (path: string) =>
        (await request(at(url, path), { headers: { "X-Plex-Token": key } }))
          .MediaContainer;
      const [sessions, sections] = await Promise.all([
        get("/status/sessions"),
        get("/library/sections"),
      ]);
      const libraries = sections.Directory ?? [];
      if (libraries.length > maxLibraries)
        throw new WidgetError("Too many libraries");
      const count = async (type: string, query = "") =>
        sum(
          await Promise.all(
            libraries
              .filter((section: any) => section.type === type)
              .map(async (section: any) => {
                // Asks for no items, only how many there are.
                const page = `X-Plex-Container-Start=0&X-Plex-Container-Size=0${query}`;
                return (
                  await get(
                    `/library/sections/${encodeURIComponent(section.key)}/all?${page}`,
                  )
                ).totalSize;
              }),
          ),
        );
      const album = "&type=9";
      return [
        number(sessions.size),
        ...(await Promise.all([
          count("movie"),
          count("show"),
          count("artist", album),
        ])),
      ];
    },
  },

  stash: {
    labels: ({ show = stashDefaults }) =>
      show.map((name) => stashStats[name].label),
    async read({ url, show = stashDefaults }, { key }, request) {
      const { data } = await request(at(url, "/graphql"), {
        headers: key ? { ApiKey: key } : {},
        body: {
          query: `{ stats { ${show.map((name) => stashStats[name].field).join(" ")} } }`,
        },
      });
      return show.map((name) => {
        const { field, unit } = stashStats[name];
        const value = number(data.stats[field]);
        if (unit === "bytes") return { bytes: value };
        return unit === "seconds" ? { seconds: value } : value;
      });
    },
  },

  filebrowser: {
    labels: ["Available", "Used", "Total"],
    async read({ url, source }, { key }, request) {
      const all = await request(at(url, "/api/settings/sources"), bearer(key));
      if (source !== undefined && !Object.hasOwn(all, source))
        throw new WidgetError("The key can't see that source");
      const sources: any[] =
        source === undefined ? Object.values(all) : [all[source]];
      if (sources.length === 0)
        throw new WidgetError("The key can't see any source");
      // "used" would be the size of the indexed files, not of everything on the disk.
      const used = sum(sources.map(({ usedAlt }) => usedAlt));
      const total = sum(sources.map(({ total }) => total));
      return [total - used, used, total].map((bytes) => ({ bytes }));
    },
  },

  pocketid: {
    labels: ["Users", "Groups", "Clients", "Sign-ins (24h)"],
    async read({ url }, { key }, request) {
      const count = async (path: string, query = "") => {
        // Asks for one item, only to learn how many there are.
        const address = at(
          url,
          `/api/admin/${path}?pagination[limit]=1${query}`,
        );
        return number(
          (await request(address, { headers: { "X-API-Key": key } })).pagination
            .totalItems,
        );
      };
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      // With a passkey, with a login code, and approved on another device.
      const signIns = ["SIGN_IN", "TOKEN_SIGN_IN", "REMOTE_SIGN_IN"]
        .map((event) => `&filters[event]=${event}`)
        .join("");
      return Promise.all([
        count("users"),
        count("user-groups"),
        count("clients"),
        count("audit-logs", `&from=${since}${signIns}`),
      ]);
    },
  },

  infisical: {
    labels: ["Projects", "Folders", "Secrets", "Changed (30d)"],
    // Each read lists every secret and leaves a line in Infisical's audit log for each environment.
    interval: 5 * 60 * 1000,
    async read(_, __, request, infisical) {
      if (!infisical) throw new WidgetError("Not set up");
      const { projects } = await infisical.get(
        "/api/v1/projects?type=secret-manager",
        request,
        { retry: true },
      );
      const environments: { projectId: string; environment: string }[] =
        projects.flatMap(({ id, environments }: any) =>
          environments.map(({ slug }: any) => ({
            projectId: id,
            environment: slug,
          })),
        );
      if (environments.length > maxEnvironments)
        throw new WidgetError("Too many environments");
      // Names and dates only. Infisical leaves the values out, also for an identity that may read them.
      const options = {
        secretPath: "/",
        recursive: "true",
        viewSecretValue: "false",
        expandSecretReferences: "false",
        includeImports: "false",
      };
      const lists: any[][] = await Promise.all(
        environments.map(async (environment) => {
          const query = new URLSearchParams({ ...environment, ...options });
          return (await infisical.get(`/api/v4/secrets?${query}`, request))
            .secrets;
        }),
      );
      const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
      const count = (matches: (secret: any) => boolean) =>
        sum(lists.map((secrets) => secrets.filter(matches).length));
      // Those with a secret in them. The top level of an environment is not a folder.
      const folders = lists.map(
        (secrets) =>
          new Set(
            secrets
              .map(({ secretPath }) => secretPath)
              .filter((path) => path !== "/"),
          ).size,
      );
      return [
        number(projects.length),
        sum(folders),
        count(() => true),
        count(({ updatedAt }) => date(updatedAt) >= monthAgo),
      ];
    },
  },

  grafana: {
    labels: ["Dashboards", "Data sources", "Alert rules", "Firing"],
    async read(
      { url, alertmanager = "grafana" },
      { username, password },
      request,
    ) {
      const credentials = Buffer.from(`${username}:${password}`).toString(
        "base64",
      );
      const headers = { Authorization: `Basic ${credentials}` };
      const firing = "active=true&silenced=false&inhibited=false";
      const [stats, alerts] = await Promise.all([
        request(at(url, "/api/admin/stats"), { headers }),
        request(
          at(url, `/api/alertmanager/${alertmanager}/api/v2/alerts?${firing}`),
          { headers },
        ),
      ]);
      return [
        stats.dashboards,
        stats.datasources,
        stats.alerts,
        alerts.length,
      ].map(number);
    },
  },

  unifi: {
    labels: ["Uptime", "WAN", "LAN users", "WLAN users"],
    async read(
      { url, site = "default", insecureSkipVerify },
      { key },
      request,
    ) {
      const { data } = await request(
        at(url, `/proxy/network/api/s/${site}/stat/health`),
        {
          headers: { "X-API-KEY": key },
          insecureSkipVerify,
        },
      );
      const part = (name: string) =>
        data.find(({ subsystem }: any) => subsystem === name) ?? {};
      // Left out for a kind of network that the console does not manage.
      const users = (name: string) =>
        part(name).num_user == null ? null : number(part(name).num_user);
      const wan = part("wan");
      // A console without a gateway has no uptime or internet connection to report.
      const uptime = wan["gw_system-stats"]?.uptime;
      return [
        uptime == null ? null : { seconds: number(Number(uptime)) },
        wan.status === undefined || wan.status === "unknown"
          ? null
          : wan.status === "ok"
            ? "Up"
            : "Down",
        users("lan"),
        users("wlan"),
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
      const status = tunnelStatuses.get(result.status);
      // Without the status itself, because errors are logged.
      if (!status) throw new Error("unknown status");
      const connected = Date.parse(result.conns_active_at ?? "");
      return [
        status,
        Number.isNaN(connected)
          ? null
          : { seconds: Math.max(0, (Date.now() - connected) / 1000) },
      ];
    },
  },

  prometheus: {
    labels: ["Targets up", "Targets down", "Targets total"],
    async read({ url }, _, request) {
      // The list of targets would say the same, but runs to megabytes in a cluster.
      const query = encodeURIComponent('count_values("up", up)');
      const { data } = await request(at(url, `/api/v1/query?query=${query}`));
      const count = (up: string) =>
        sum(
          data.result
            .filter(({ metric }: any) => metric.up === up)
            .map(({ value }: any) => Number(value[1])),
        );
      return [count("1"), count("0"), count("1") + count("0")];
    },
  },

  homeassistant: {
    labels: ["People home", "Lights on", "Switches on"],
    async read({ url }, { key }, request) {
      const count = (domain: string, state: string) =>
        `[states.${domain} | selectattr("state", "eq", "${state}") | list | count, states.${domain} | list | count]`;
      const template = `{{ [${count("person", "home")}, ${count("light", "on")}, ${count("switch", "on")}] | to_json }}`;
      const counts = await request(at(url, "/api/template"), {
        ...bearer(key),
        body: { template },
      });
      // Everything returned here goes to every browser.
      if (counts.length !== 3) throw new Error("expected three counts");
      return counts.map(
        ([some, all]: unknown[]) => `${number(some)} / ${number(all)}`,
      );
    },
  },

  truenas: {
    labels: ["Load", "Uptime", "Alerts"],
    async read({ url, insecureSkipVerify }, { key }) {
      const address = at(url, "/api/current").replace(/^http/, "ws");
      const [info, alerts] = (await callTrueNas(
        address,
        key,
        ["system.info", "alert.list"],
        insecureSkipVerify,
      )) as any[];
      return [
        { percent: (number(info.loadavg[0]) / number(info.cores)) * 100 },
        { seconds: number(info.uptime_seconds) },
        number(alerts.filter(({ dismissed }: any) => !dismissed).length),
      ];
    },
  },

  prometheusQuery: {
    labels: ({ queries }) => queries.map(({ label }) => label),
    read({ url, queries }, _, request) {
      return Promise.all(
        queries.map(async ({ query, format }) => {
          const { data } = await request(
            at(url, `/api/v1/query?query=${encodeURIComponent(query)}`),
          );
          const { resultType, result } = data;
          if (result.length === 0) return null;
          // A scalar is one [time, value] pair, a vector is a list of series that each have one.
          if (resultType === "vector" && result.length > 1)
            throw new WidgetError("A query gave more than one number");
          const value = Number(
            resultType === "vector" ? result[0].value[1] : result[1],
          );
          // Dividing by zero, for example.
          if (!Number.isFinite(value)) return null;
          if (format === "percent") return { percent: value };
          if (format === "bytes") return { bytes: value };
          return format === "duration" ? { seconds: value } : value;
        }),
      );
    },
  },
};

const tunnelStatuses = new Map<unknown, string>([
  ["healthy", "Healthy"],
  ["degraded", "Degraded"],
  ["down", "Down"],
  ["inactive", "Inactive"],
]);

type StashStat = NonNullable<Options["stash"]["show"]>[number];

const stashDefaults: StashStat[] = [
  "scenes",
  "images",
  "galleries",
  "performers",
];

const stashStats: Record<
  StashStat,
  { label: string; field: string; unit?: "bytes" | "seconds" }
> = {
  scenes: { label: "Scenes", field: "scene_count" },
  sceneSize: { label: "Scenes size", field: "scenes_size", unit: "bytes" },
  sceneDuration: {
    label: "Scenes duration",
    field: "scenes_duration",
    unit: "seconds",
  },
  images: { label: "Images", field: "image_count" },
  imageSize: { label: "Images size", field: "images_size", unit: "bytes" },
  galleries: { label: "Galleries", field: "gallery_count" },
  performers: { label: "Performers", field: "performer_count" },
  studios: { label: "Studios", field: "studio_count" },
  groups: { label: "Groups", field: "group_count" },
  tags: { label: "Tags", field: "tag_count" },
  playCount: { label: "Plays", field: "total_play_count" },
  playDuration: {
    label: "Time played",
    field: "total_play_duration",
    unit: "seconds",
  },
};

const at = (url: string, path: string) => url.replace(/\/+$/, "") + path;
const bearer = (key: string) => ({
  headers: { Authorization: `Bearer ${key}` },
});

function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error("expected a number");
  return value;
}

function date(value: unknown): number {
  const time = typeof value === "string" ? Date.parse(value) : Number.NaN;
  if (Number.isNaN(time)) throw new Error("expected a date");
  return time;
}

function sum(values: unknown[]): number {
  return values.map(number).reduce((total, value) => total + value, 0);
}
