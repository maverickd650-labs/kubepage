import {
  CustomObjectsApi,
  type KubeConfig,
  type KubernetesListObject,
  type KubernetesObject,
  makeInformer,
} from "@kubernetes/client-node";
import { log } from "./log";

const group = "kubepage.maverickd650.dev";
const version = "v1alpha1";

export interface Watched<T> {
  list(): T[];
  /** True once the resources have been read for the first time. */
  synced(): boolean;
  stop(): void;
}

/** Keeps an in-memory copy of one kind of resource, in one namespace or in all of them. */
export function watchResources<T extends KubernetesObject>(
  kubeConfig: KubeConfig,
  plural: string,
  namespace: string | undefined,
  onChange: () => void,
): Watched<T> {
  const api = kubeConfig.makeApiClient(CustomObjectsApi);
  const path = namespace
    ? `/apis/${group}/${version}/namespaces/${encodeURIComponent(namespace)}/${plural}`
    : `/apis/${group}/${version}/${plural}`;
  const maxRetryDelay = 30_000;
  let retryDelay = 1_000;
  let synced = false;
  let stopped = false;
  let retry: NodeJS.Timeout | undefined;

  const informer = makeInformer<T>(kubeConfig, path, async () => {
    const list = await (namespace
      ? api.listNamespacedCustomObject({ group, version, namespace, plural })
      : api.listClusterCustomObject({ group, version, plural }));
    // The informer stores the list as soon as this returns, so wait for that first.
    setImmediate(() => {
      synced = true;
      retryDelay = 1_000;
      onChange();
    });
    return list as KubernetesListObject<T>;
  });

  const start = () => {
    informer.start().catch(restart);
  };
  // The informer reconnects by itself when a watch ends normally, but stops on an error.
  const restart = (error: unknown) => {
    if (stopped || retry) return;
    log("warn", `Watching ${plural} failed, trying again in ${retryDelay / 1000}s`, { error: describe(error) });
    retry = setTimeout(() => {
      retry = undefined;
      start();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, maxRetryDelay);
  };

  informer.on("change", onChange);
  informer.on("error", restart);
  start();

  return {
    list: () => [...informer.list()],
    synced: () => synced,
    stop: () => {
      stopped = true;
      clearTimeout(retry);
      void informer.stop();
    },
  };
}

function describe(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "number") {
    return `HTTP ${error.code}`;
  }
  return error instanceof Error ? error.message : String(error);
}
