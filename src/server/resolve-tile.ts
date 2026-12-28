import type { PodStatus } from "../shared/page";
import type { HttpRoute, Pod, TileResource } from "./kinds";
import type { SecretReader } from "./secrets";
import type { ExternalSecretReader } from "./widgets/api-server";
import { type ResolvedWidget, resolveWidget } from "./widgets/resolve";

/** What tiles can refer to. Undefined means it could not be read. */
export interface Cluster {
  routes: HttpRoute[] | undefined;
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
  const { href, problem } = resolveLink(resource, cluster.routes);
  const widget = resolveWidget(
    resource,
    cluster.readSecret,
    cluster.listExternalSecrets,
    cluster.mayListExternalSecrets,
  );
  return {
    resource,
    href,
    pods: podStatus(resource, cluster.pods),
    widget,
    problem: problem ?? widget?.problem,
    pending: widget && !widget.read && !widget.problem,
  };
}

function resolveLink(
  { metadata, spec }: TileResource,
  routes: HttpRoute[] | undefined,
): Pick<ResolvedTile, "href" | "problem"> {
  if (!spec.routeRef) return { href: spec.href };
  const { name, path = "/", scheme = "https" } = spec.routeRef;
  if (!routes) {
    return {
      problem: {
        reason: "RoutesUnavailable",
        message:
          "HTTPRoutes can't be read. Check the Gateway API is installed and kubepage may list them.",
      },
    };
  }
  const route = routes.find(
    (route) =>
      route.metadata?.name === name &&
      route.metadata.namespace === metadata?.namespace,
  );
  if (!route) {
    return {
      problem: {
        reason: "RouteNotFound",
        message: `There is no HTTPRoute named ${name} in this namespace.`,
      },
    };
  }
  const hostname = route.spec?.hostnames?.find(
    (hostname) => !hostname.startsWith("*"),
  );
  if (!hostname) {
    return {
      problem: {
        reason: "RouteHasNoHostname",
        message: `HTTPRoute ${name} has no exact hostname to link to. Set href instead.`,
      },
    };
  }
  return { href: `${scheme}://${hostname}${path}` };
}

function podStatus(
  { metadata, spec }: TileResource,
  pods: Pod[] | undefined,
): PodStatus | undefined {
  if (!spec.podLabels || !pods) return undefined;
  const wanted = Object.entries(spec.podLabels);
  const labelled = pods.filter(
    (pod) =>
      pod.metadata?.namespace === metadata?.namespace &&
      // A finished Job's pod is not something that should be running.
      pod.status?.phase !== "Succeeded" &&
      wanted.every(([key, value]) => pod.metadata?.labels?.[key] === value),
  );
  // Kubernetes keeps a pod that was evicted, or stopped with its node, long after another took its place.
  const current = labelled.filter((pod) => pod.status?.phase !== "Failed");
  const matching = current.length > 0 ? current : labelled;
  if (matching.length === 0) return "not found";
  const ready = matching.filter((pod) =>
    pod.status?.conditions?.some(
      ({ type, status }) => type === "Ready" && status === "True",
    ),
  );
  if (ready.length === matching.length) return "running";
  return ready.length > 0 ? "partial" : "down";
}
