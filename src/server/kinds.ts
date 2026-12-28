import {
  CoreV1Api,
  CustomObjectsApi,
  type KubeConfig,
  type KubernetesListObject,
  type KubernetesObject,
} from "@kubernetes/client-node";
import type { DashboardSpec } from "../crds/dashboard";
import type { TileSpec } from "../crds/tile";
import type { Kind } from "./resources";

export const group = "kubepage.maverickd650.dev";
export const version = "v1alpha1";

export interface Condition {
  type: string;
  status: "True" | "False" | "Unknown";
  reason: string;
  message: string;
  lastTransitionTime: string;
  observedGeneration?: number;
}

export interface Status {
  href?: string;
  observedGeneration?: number;
  conditions?: Condition[];
}

export type DashboardResource = KubernetesObject & {
  spec: DashboardSpec;
  status?: Status;
};
export type TileResource = KubernetesObject & {
  spec: TileSpec;
  status?: Status;
};
export type HttpRoute = KubernetesObject & { spec?: { hostnames?: string[] } };
export type Pod = KubernetesObject & {
  status?: { phase?: string; conditions?: { type: string; status: string }[] };
};

export function kinds(kubeConfig: KubeConfig) {
  const custom = kubeConfig.makeApiClient(CustomObjectsApi);
  const core = kubeConfig.makeApiClient(CoreV1Api);

  const customKind = <T extends KubernetesObject>(
    group: string,
    version: string,
    plural: string,
  ): Kind<T> => ({
    plural,
    apiPath: `/apis/${group}/${version}`,
    list: async (namespace) =>
      (await (namespace
        ? custom.listNamespacedCustomObject({
            group,
            version,
            namespace,
            plural,
          })
        : custom.listClusterCustomObject({
            group,
            version,
            plural,
          }))) as KubernetesListObject<T>,
  });
  const pods: Kind<Pod> = {
    plural: "pods",
    apiPath: "/api/v1",
    list: async (namespace) =>
      (await (namespace
        ? core.listNamespacedPod({ namespace })
        : core.listPodForAllNamespaces())) as KubernetesListObject<Pod>,
  };

  return {
    dashboards: customKind<DashboardResource>(group, version, "dashboards"),
    tiles: customKind<TileResource>(group, version, "tiles"),
    routes: customKind<HttpRoute>(
      "gateway.networking.k8s.io",
      "v1",
      "httproutes",
    ),
    pods,
  };
}
