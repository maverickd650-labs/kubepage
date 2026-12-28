import {
  CustomObjectsApi,
  type KubeConfig,
  PatchStrategy,
  setHeaderOptions,
} from "@kubernetes/client-node";
import { type Delays, usualDelays } from "./delays";
import {
  type DashboardResource,
  group,
  type Status,
  type TileResource,
  version,
} from "./kinds";
import { log } from "./log";
import type { Problem, ResolvedTile } from "./resolve-tile";
import { describeError } from "./resources";

/**
 * Writes the Ready condition of each resource when it is not already right.
 *
 * Every replica does this. They all work out the same answer from the same
 * resources, so whichever is first writes it and the others find nothing to do.
 */
export class StatusWriter {
  readonly #api: CustomObjectsApi;
  readonly #lastWrite = new Map<string, number>();
  #timer: NodeJS.Timeout | undefined;
  #stopped = false;
  #failing = false;

  /** `again` is called when a write had to wait, and should lead to another update(). */
  constructor(
    kubeConfig: KubeConfig,
    private readonly again: () => void,
    private readonly delays: Delays = usualDelays,
  ) {
    this.#api = kubeConfig.makeApiClient(CustomObjectsApi);
  }

  update(
    dashboard: DashboardResource | undefined,
    tiles: ResolvedTile[],
  ): void {
    if (dashboard) this.#write("dashboards", dashboard, {});
    for (const { resource, href, problem, pending } of tiles) {
      if (!pending) this.#write("tiles", resource, { href, problem });
    }
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
  }

  #write(
    plural: string,
    resource: DashboardResource | TileResource,
    result: { href?: string; problem?: Problem },
  ): void {
    const status = nextStatus(resource, result, new Date());
    if (!status || this.#stopped) return;
    const key = resource.metadata?.uid ?? "";
    const now = Date.now();
    const last = this.#lastWrite.get(key) ?? 0;
    // Also stops two versions of kubepage that disagree from writing in a tight loop.
    if (now - last < this.delays.statusWrite) {
      this.#tryAgainIn(this.delays.statusWrite);
      return;
    }
    for (const [other, time] of this.#lastWrite)
      if (now - time > this.delays.statusWrite) this.#lastWrite.delete(other);
    this.#lastWrite.set(key, now);

    const { name = "", namespace = "" } = resource.metadata ?? {};
    this.#api
      .patchNamespacedCustomObjectStatus(
        {
          group,
          version,
          namespace,
          plural,
          name,
          body: { status: { ...status, href: status.href ?? null } },
        },
        setHeaderOptions("Content-Type", PatchStrategy.MergePatch),
      )
      .then(() => {
        this.#failing = false;
      })
      .catch((error) => {
        // Deleted in the meantime.
        if (error?.code === 404 || this.#stopped) return;
        if (!this.#failing) {
          const resource = `${plural}/${namespace}/${name}`;
          log("warn", "Can't write status, will keep trying", {
            resource,
            error: describeError(error),
          });
        }
        this.#failing = true;
        this.#tryAgainIn(this.delays.statusRetry);
      });
  }

  #tryAgainIn(delay: number): void {
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      this.again();
    }, delay);
  }
}

/** The status the resource should have, or undefined if it already has it. */
export function nextStatus(
  { metadata, status: current }: DashboardResource | TileResource,
  { href, problem }: { href?: string; problem?: Problem },
  now: Date,
): Status | undefined {
  const generation = metadata?.generation;
  const previous = current?.conditions?.find(({ type }) => type === "Ready");
  const status = problem ? "False" : "True";
  const { reason, message } = problem ?? {
    reason: "Shown",
    message: "Shown on the page.",
  };
  if (
    previous?.status === status &&
    previous.reason === reason &&
    previous.message === message &&
    previous.observedGeneration === generation &&
    current?.observedGeneration === generation &&
    current?.href === href
  ) {
    return undefined;
  }
  const lastTransitionTime =
    previous?.status === status
      ? previous.lastTransitionTime
      : now.toISOString();
  return {
    href,
    observedGeneration: generation,
    conditions: [
      {
        type: "Ready",
        status,
        reason,
        message,
        lastTransitionTime,
        observedGeneration: generation,
      },
    ],
  };
}
