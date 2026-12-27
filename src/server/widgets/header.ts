import {
  CoreV1Api,
  CustomObjectsApi,
  type KubeConfig,
  type KubernetesListObject,
  type KubernetesObject,
} from "@kubernetes/client-node";
import type { DashboardSpec } from "../../shared/crds.gen";
import type { Disk, HeaderValues, Usage } from "../../shared/page";
import type { Source } from "./poller";
import { quantity } from "./quantity";
import { type Request, WidgetError } from "./request";

type Widget = NonNullable<DashboardSpec["header"]>[number];
type Options<Name extends keyof Widget> = NonNullable<Widget[Name]>;
type Amounts = Record<string, string>;
type NodeMetrics = KubernetesObject & { usage: Amounts };
type LonghornNode = KubernetesObject & {
  status?: {
    diskStatus?: Record<
      string,
      { storageAvailable?: number; storageMaximum?: number }
    >;
  };
};

const timeout = 10_000;

/** Finds the header widgets that show something the server has to read. By place in the header. */
export function headerReader(
  kubeConfig: KubeConfig,
): (header: DashboardSpec["header"]) => Map<string, Source<HeaderValues>> {
  const core = kubeConfig.makeApiClient(CoreV1Api);
  const custom = kubeConfig.makeApiClient(CustomObjectsApi);

  const readCluster = async ({
    label = "cluster",
    nodes: each,
  }: Options<"cluster">) => {
    const [nodes, metrics] = await Promise.all([
      ask(core.listNode(), "The API server has no nodes"),
      ask(
        custom.listClusterCustomObject({
          group: "metrics.k8s.io",
          version: "v1beta1",
          plural: "nodes",
        }),
        "metrics-server is not installed",
      ) as Promise<KubernetesListObject<NodeMetrics>>,
    ]);
    return { usage: clusterUsage(nodes.items, metrics.items, label, each) };
  };

  const readLonghorn = async ({
    namespace = "longhorn-system",
    nodes: each,
  }: Options<"longhorn">) => {
    const { items } = (await ask(
      custom.listNamespacedCustomObject({
        group: "longhorn.io",
        version: "v1beta2",
        namespace,
        plural: "nodes",
      }),
      "Longhorn is not installed",
    )) as KubernetesListObject<LonghornNode>;
    if (items.length === 0)
      throw new WidgetError("No Longhorn nodes in that namespace");
    return { disks: longhornDisks(items, each) };
  };

  return (header = []) =>
    new Map(
      header.flatMap((widget, index): [string, Source<HeaderValues>][] => {
        const { cluster, longhorn, weather } = widget;
        const source = (
          read: Source<HeaderValues>["read"],
          interval?: number,
        ): [string, Source<HeaderValues>][] => [
          [
            String(index),
            { fingerprint: JSON.stringify(widget), read, interval },
          ],
        ];
        if (cluster) return source(() => readCluster(cluster));
        if (longhorn) return source(() => readLonghorn(longhorn));
        // Open-Meteo works in steps of 15 minutes.
        if (weather)
          return source(
            (request) => readWeather(weather, request),
            15 * 60_000,
          );
        return [];
      }),
    );
}

export function clusterUsage(
  nodes: (KubernetesObject & { status?: { capacity?: Amounts } })[],
  metrics: NodeMetrics[],
  label: string,
  each = false,
): Usage[] {
  const amounts = (from: Amounts = {}) => ({
    cpu: quantity(from.cpu),
    memory: quantity(from.memory),
  });
  const usage = nodes.map(({ metadata, status }): Usage => {
    const measured = metrics.find(
      (metric) => metric.metadata?.name === metadata?.name,
    );
    return {
      name: metadata?.name ?? "",
      used: measured ? amounts(measured.usage) : null,
      total: amounts(status?.capacity),
    };
  });
  // A node that can't be measured counts for neither side, or the cluster would look emptier than it is.
  const known = usage.flatMap(({ used, total }) =>
    used ? [{ used, total }] : [],
  );
  const add = (part: "used" | "total") => ({
    cpu: sum(known.map((node) => node[part].cpu)),
    memory: sum(known.map((node) => node[part].memory)),
  });
  const whole = {
    name: label,
    used: known.length ? add("used") : null,
    total: add("total"),
  };
  return each ? [whole, ...usage.sort(byName)] : [whole];
}

export function longhornDisks(nodes: LonghornNode[], each = false): Disk[] {
  const disks = nodes.map(({ metadata, status }): Disk => {
    const disks = Object.values(status?.diskStatus ?? {});
    return {
      name: metadata?.name ?? "",
      free: sum(disks.map(({ storageAvailable = 0 }) => storageAvailable)),
      total: sum(disks.map(({ storageMaximum = 0 }) => storageMaximum)),
    };
  });
  const whole = {
    name: "longhorn",
    free: sum(disks.map(({ free }) => free)),
    total: sum(disks.map(({ total }) => total)),
  };
  return each ? [whole, ...disks.sort(byName)] : [whole];
}

export async function readWeather(
  { latitude, longitude, units = "metric" }: Options<"weather">,
  request: Request,
): Promise<HeaderValues> {
  const query = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "temperature_2m,weather_code,is_day",
    temperature_unit: units === "imperial" ? "fahrenheit" : "celsius",
  });
  const { current } = await request(
    `https://api.open-meteo.com/v1/forecast?${query}`,
  );
  const { temperature_2m: temperature, weather_code: code, is_day } = current;
  if (typeof temperature !== "number" || typeof code !== "number")
    throw new Error("expected a number");
  return { weather: { temperature, code, day: is_day === 1 } };
}

/** Waits for the API server, and says what is wrong in words that fit on the page. */
async function ask<T>(answer: Promise<T>, notFound: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new WidgetError("No answer from the API server")),
      timeout,
    );
  });
  try {
    return await Promise.race([answer, late]);
  } catch (cause) {
    if (cause instanceof WidgetError) throw cause;
    const code = (cause as { code?: unknown } | undefined)?.code;
    const problem =
      code === 403
        ? "kubepage is not allowed to read this"
        : code === 404
          ? notFound
          : "Can't reach the API server";
    throw new WidgetError(problem, { cause });
  } finally {
    clearTimeout(timer);
  }
}

const sum = (values: number[]) =>
  values.reduce((total, value) => total + value, 0);
const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "en", { numeric: true });
