import type { PodStatus } from "../shared/page";
import type { HttpRoute, Pod, TileResource } from "./kinds";
import type { SecretReader } from "./secrets";
import type { ExternalSecretReader } from "./widgets/api-server";
import { type ResolvedWidget, resolveWidget } from "./widgets/resolve";

/** What tiles can refer to. Undefined means it could not be read. */
export interface Cluster {
  routes: HttpRoute[] | undefined;
  /** Whether the routes can't be read until someone changes the cluster. If not, reading them is still being tried. */
  routesRefused: boolean;
  pods: Pod[] | undefined;
  readSecret: SecretReader;
  listExternalSecrets: ExternalSecretReader;
  mayListExternalSecrets: () => boolean | undefined;
}

export interface Problem {
  reason: string;
  message: string;
}

export interface ResolvedTile {
  resource: TileResource;
  href?: string;
  pods?: PodStatus;
  widget?: ResolvedWidget;
  /** Something the author of the Tile has to fix. */
  problem?: Problem;
  /** True until everything the tile refers to has been looked up, so whether there is a problem is not known yet. */
  pending?: boolean;
}

export function resolveTile(
  resource: TileResource,
  cluster: Cluster,
): ResolvedTile {
  const link = resolveLink(resource, cluster);
  const widget = resolveWidget(
    resource,
    cluster.readSecret,
    cluster.listExternalSecrets,
    cluster.mayListExternalSecrets,
  );
  return {
    resource,
    href: link.href,
    pods: podStatus(resource, cluster.pods),
    widget,
    problem: link.problem ?? widget?.problem,
    pending: link.pending || (widget && !widget.read && !widget.problem),
  };
}

function resolveLink(
  resource: TileResource,
  { routes, routesRefused }: Cluster,
): Pick<ResolvedTile, "href" | "problem" | "pending"> {
  const { metadata, spec } = resource;
  if (!spec.routeRef) return { href: spec.href };
  if (!routes && !routesRefused)
    return { href: lastLink(resource), pending: true };
  const { name, path = "/", scheme = "https" } = spec.routeRef;
  const found = findHostname(name, metadata?.namespace, routes);
  if (typeof found !== "string") return { problem: found };
  return { href: `${scheme}://${found}${path}` };
}

/** The link in the Tile's status, unless the Tile has changed since it was written. */
function lastLink({ metadata, spec, status }: TileResource) {
  if (status?.observedGeneration !== metadata?.generation) return undefined;
  const { scheme = "https" } = spec.routeRef ?? {};
  // The API server checks the addresses in a spec, but not this one.
  return status?.href?.startsWith(`${scheme}://`) ? status.href : undefined;
}

/** The hostname to link to, or why the HTTPRoute doesn't give one. */
function findHostname(
  name: string,
  namespace: string | undefined,
  routes: HttpRoute[] | undefined,
): string | Problem {
  if (!routes) {
    return {
      reason: "RoutesUnavailable",
      message:
        "HTTPRoutes can't be read. Check the Gateway API is installed and kubepage may list them.",
    };
  }
  const route = routes.find(
    ({ metadata }) =>
      metadata?.name === name && metadata.namespace === namespace,
  );
  if (!route) {
    return {
      reason: "RouteNotFound",
      message: `There is no HTTPRoute named ${name} in this namespace.`,
    };
  }
  return (
    exactHostname(route) ?? {
      reason: "RouteHasNoHostname",
      message: `HTTPRoute ${name} has no exact hostname to link to. Set href instead.`,
    }
  );
}

function exactHostname({ spec }: HttpRoute): string | undefined {
  return spec?.hostnames?.find((hostname) => !hostname.startsWith("*"));
}

function podStatus(
  { metadata, spec }: TileResource,
  pods: Pod[] | undefined,
): PodStatus | undefined {
  if (!spec.podLabels || !pods) return undefined;
  return summarize(findPods(spec.podLabels, metadata?.namespace, pods));
}

/** The pods that say how the app is doing now. */
function findPods(
  labels: Record<string, string>,
  namespace: string | undefined,
  pods: Pod[],
): Pod[] {
  const labelled = pods.filter(
    (pod) =>
      pod.metadata?.namespace === namespace &&
      // A finished Job's pod is not something that should be running.
      pod.status?.phase !== "Succeeded" &&
      hasLabels(pod, labels),
  );
  // Kubernetes keeps a pod that was evicted, or stopped with its node, long after another took its place.
  const current = labelled.filter((pod) => pod.status?.phase !== "Failed");
  return current.length > 0 ? current : labelled;
}

function hasLabels({ metadata }: Pod, wanted: Record<string, string>): boolean {
  return Object.entries(wanted).every(
    ([key, value]) => metadata?.labels?.[key] === value,
  );
}

function summarize(pods: Pod[]): PodStatus {
  if (pods.length === 0) return "not found";
  const ready = pods.filter(isReady).length;
  if (ready === pods.length) return "running";
  return ready > 0 ? "partial" : "down";
}

function isReady({ status }: Pod): boolean | undefined {
  return status?.conditions?.some(
    ({ type, status }) => type === "Ready" && status === "True",
  );
}
