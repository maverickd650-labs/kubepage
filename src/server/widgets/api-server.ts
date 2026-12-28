import {
  CustomObjectsApi,
  type KubeConfig,
  type KubernetesListObject,
  type KubernetesObject,
} from "@kubernetes/client-node";
import { WidgetError } from "./request";

const timeout = 10_000;

export type ExternalSecret = KubernetesObject & {
  status?: {
    refreshTime?: string | null;
    conditions?: { type: string; status: string }[];
  };
};

/** Lists the ExternalSecrets that take their values from a ClusterSecretStore. */
export type ExternalSecretReader = (
  clusterSecretStore: string,
) => Promise<ExternalSecret[]>;

export function externalSecretReader(
  kubeConfig: KubeConfig,
): ExternalSecretReader {
  const custom = kubeConfig.makeApiClient(CustomObjectsApi);
  return async (store) => {
    const { items } = (await ask(
      custom.listClusterCustomObject({
        group: "external-secrets.io",
        version: "v1",
        plural: "externalsecrets",
        // The API server does the filtering, so those of other stores never get here.
        fieldSelector: `spec.secretStoreRef.kind=ClusterSecretStore,spec.secretStoreRef.name=${store}`,
      }),
      "External Secrets is not installed",
    )) as KubernetesListObject<ExternalSecret>;
    return items;
  };
}

/** Waits for the API server, and says what is wrong in words that fit on the page. */
export async function ask<T>(answer: Promise<T>, notFound: string): Promise<T> {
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
