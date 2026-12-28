import {
  type KubeConfig,
  type KubernetesListObject,
  type KubernetesObject,
  makeInformer,
} from "@kubernetes/client-node";
import { type Delays, usualDelays } from "./delays";
import { log } from "./log";

export interface Watched<T> {
  list(): T[];
  /** True once the resources have been read. Stays true through a later outage, when list() is the last known state. */
  read(): boolean;
  /** True once reading them has been tried, whether or not that worked. */
  tried(): boolean;
  stop(): void;
}

export interface Kind<T extends KubernetesObject> {
  plural: string;
  /** For example /api/v1 or /apis/apps/v1. */
  apiPath: string;
  list(namespace: string | undefined): Promise<KubernetesListObject<T>>;
}

/** An error this long after the last one is a new problem. Well over the time between two retries. */
const newProblemAfter = 5 * 60_000;

/** Keeps an in-memory copy of one kind of resource, in one namespace or in all of them. */
export function watchResources<T extends KubernetesObject>(
  kubeConfig: KubeConfig,
  { plural, apiPath, list }: Kind<T>,
  namespace: string | undefined,
  onChange: () => void,
  delays: Delays = usualDelays,
): Watched<T> {
  const path = namespace
    ? `${apiPath}/namespaces/${encodeURIComponent(namespace)}/${plural}`
    : `${apiPath}/${plural}`;
  let retryDelay = delays.watchRetry;
  let read = false;
  let tried = false;
  let stopped = false;
  let retry: NodeJS.Timeout | undefined;
  let lastProblem: string | undefined;
  let lastFailure = 0;

  const informer = makeInformer<T>(kubeConfig, path, async () => {
    const result = await list(namespace);
    // The informer stores the list as soon as this returns, so wait for that first.
    setImmediate(() => {
      if (lastProblem) log("info", `Watching ${plural} again`, { namespace });
      read = tried = true;
      retryDelay = delays.watchRetry;
      lastProblem = undefined;
      onChange();
    });
    return result;
  });

  const start = () => {
    informer.start().catch(restart);
  };
  // The informer reconnects by itself when a watch ends normally, but stops on an error.
  const restart = (error: unknown) => {
    if (stopped || retry) return;
    const problem = describeError(error);
    // A watch that resumes where it stopped doesn't list again, so only the time tells that it had recovered.
    if (Date.now() - lastFailure > newProblemAfter) {
      retryDelay = delays.watchRetry;
      lastProblem = undefined;
    }
    lastFailure = Date.now();
    // Say it once, not on every retry: a cluster without the Gateway API fails here for good.
    if (problem !== lastProblem)
      log("warn", `Can't watch ${plural}, will keep trying`, {
        namespace,
        error: problem,
      });
    lastProblem = problem;
    if (!tried) {
      tried = true;
      onChange();
    }
    retry = setTimeout(() => {
      retry = undefined;
      start();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, delays.watchRetryMax);
  };

  informer.on("change", onChange);
  informer.on("error", restart);
  start();

  return {
    list: () => [...informer.list()],
    read: () => read,
    tried: () => tried,
    stop: () => {
      stopped = true;
      clearTimeout(retry);
      void informer.stop();
    },
  };
}

export function describeError(error: unknown): string {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "number"
  ) {
    return `HTTP ${error.code}`;
  }
  return error instanceof Error ? error.message : String(error);
}
