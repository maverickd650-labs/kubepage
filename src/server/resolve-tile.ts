import type { PodStatus } from "../shared/page";
import type { HttpRoute, Pod, TileResource } from "./kinds";

/** What tiles can refer to. Undefined means it could not be read. */
export interface Cluster {
  routes: HttpRoute[] | undefined;
  pods: Pod[] | undefined;
}

export interface Problem {
  reason: string;
  message: string;
}

export interface ResolvedTile {
  resource: TileResource;
  href?: string;
  pods?: PodStatus;
  /** Something the author of the Tile has to fix. */
  problem?: Problem;
}

export function resolveTile(resource: TileResource, cluster: Cluster): ResolvedTile {
  return { resource, ...resolveLink(resource, cluster.routes), pods: podStatus(resource, cluster.pods) };
}

function resolveLink(
  { metadata, spec }: TileResource,
  routes: HttpRoute[] | undefined,
): Pick<ResolvedTile, "href" | "problem"> {
  if (!spec.routeRef) return { href: spec.href };
  const { name, path = "/", scheme = "https" } = spec.routeRef;
  if (!routes) {
    return { problem: { reason: "RoutesUnavailable", message: "HTTPRoutes can't be read. Check the Gateway API is installed and kubepage may list them." } };
  }
  const route = routes.find((route) => route.metadata?.name === name && route.metadata.namespace === metadata?.namespace);
  if (!route) {
    return { problem: { reason: "RouteNotFound", message: `There is no HTTPRoute named ${name} in this namespace.` } };
  }
  const hostname = route.spec?.hostnames?.find((hostname) => !hostname.startsWith("*"));
  if (!hostname) {
    return { problem: { reason: "RouteHasNoHostname", message: `HTTPRoute ${name} has no exact hostname to link to. Set href instead.` } };
  }
  return { href: `${scheme}://${hostname}${path}` };
}

function podStatus({ metadata, spec }: TileResource, pods: Pod[] | undefined): PodStatus | undefined {
  if (!spec.podLabels || !pods) return undefined;
  const wanted = Object.entries(spec.podLabels);
  const matching = pods.filter(
    (pod) =>
      pod.metadata?.namespace === metadata?.namespace &&
      // A finished Job's pod is not something that should be running.
      pod.status?.phase !== "Succeeded" &&
      wanted.every(([key, value]) => pod.metadata?.labels?.[key] === value),
  );
  if (matching.length === 0) return "not found";
  const ready = matching.filter((pod) =>
    pod.status?.conditions?.some(({ type, status }) => type === "Ready" && status === "True"),
  );
  if (ready.length === matching.length) return "running";
  return ready.length > 0 ? "partial" : "down";
}
