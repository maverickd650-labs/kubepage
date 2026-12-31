import {
  CustomObjectsApi,
  type KubeConfig,
  PatchStrategy,
  setHeaderOptions,
} from "@kubernetes/client-node";
import { type Delays, usualDelays } from "./delays";
import {
  type Condition,
  type DashboardResource,
  group,
  type Status,
  type TileResource,
  version,
} from "./kinds";
import { log } from "./log";
import type { Problem, ResolvedTile } from "./resolve-tile";
import { describeError } from "./resources";

/** What came of putting a resource on the page. */
interface Result {
  href?: string;
  problem?: Problem;
}

/** Which resource to write to. */
interface Target {
  plural: string;
  namespace: string;
  name: string;
}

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
    result: Result,
  ): void {
    const status = nextStatus(resource, result, new Date());
    if (!status || this.#stopped) return;
    if (this.#wroteRecently(resource.metadata?.uid ?? "")) {
      this.#tryAgainIn(this.delays.statusWrite);
      return;
    }
    const { name = "", namespace = "" } = resource.metadata ?? {};
    this.#patch({ plural, namespace, name }, status);
  }

  /**
   * Whether the resource was written a moment ago. If not, counts it as written now.
   * This also stops two versions of kubepage that disagree from writing in a tight loop.
   */
  #wroteRecently(uid: string): boolean {
    const now = Date.now();
    const last = this.#lastWrite.get(uid) ?? 0;
    if (now - last < this.delays.statusWrite) return true;
    for (const [other, time] of this.#lastWrite)
      if (now - time > this.delays.statusWrite) this.#lastWrite.delete(other);
    this.#lastWrite.set(uid, now);
    return false;
  }

  #patch(target: Target, status: Status): void {
    this.#api
      .patchNamespacedCustomObjectStatus(
        {
          group,
          version,
          ...target,
          body: { status: { ...status, href: status.href ?? null } },
        },
        setHeaderOptions("Content-Type", PatchStrategy.MergePatch),
      )
      .then(() => {
        this.#failing = false;
      })
      .catch((error) => this.#patchFailed(target, error));
  }

  #patchFailed({ plural, namespace, name }: Target, error: unknown): void {
    const deleted = (error as { code?: number } | undefined)?.code === 404;
    if (deleted || this.#stopped) return;
    if (!this.#failing) {
      log("warn", "Can't write status, will keep trying", {
        resource: `${plural}/${namespace}/${name}`,
        error: describeError(error),
      });
    }
    this.#failing = true;
    this.#tryAgainIn(this.delays.statusRetry);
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
  { href, problem }: Result,
  now: Date,
): Status | undefined {
  const observedGeneration = metadata?.generation;
  const previous = current?.conditions?.find(({ type }) => type === "Ready");
  const ready = { ...readyCondition(problem), observedGeneration };
  if (
    matches(previous, ready) &&
    matches(current, { href, observedGeneration })
  )
    return undefined;

  const lastTransitionTime =
    previous?.status === ready.status
      ? previous.lastTransitionTime
      : now.toISOString();
  return {
    href,
    observedGeneration,
    conditions: [{ ...ready, lastTransitionTime }],
  };
}

function readyCondition(
  problem: Problem | undefined,
): Pick<Condition, "type" | "status" | "reason" | "message"> {
  if (!problem)
    return {
      type: "Ready",
      status: "True",
      reason: "Shown",
      message: "Shown on the page.",
    };
  const { reason, message } = problem;
  return { type: "Ready", status: "False", reason, message };
}

/** Whether every field of `wanted` has the same value in `current`. */
function matches<T extends object>(
  current: Partial<T> | undefined,
  wanted: T,
): boolean {
  const fields = Object.keys(wanted) as (keyof T)[];
  return fields.every((field) => current?.[field] === wanted[field]);
}
