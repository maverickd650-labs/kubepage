import { readFileSync } from "node:fs";

/** How the infisical widget reaches Infisical, and logs in with Kubernetes Auth. */
export interface InfisicalConfig {
  url: string;
  identityId: string;
  /** Holds a service account token that is meant only for Infisical. */
  tokenFile: string;
}

export interface Config {
  port: number;
  dashboard: { namespace: string; name: string };
  /** Namespaces to read Tiles from. Empty means all of them. */
  tileNamespaces: string[];
  infisical?: InfisicalConfig;
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error(`PORT is not valid: ${env.PORT}`);
  return {
    port,
    dashboard: {
      name: env.DASHBOARD_NAME || "home",
      namespace: env.DASHBOARD_NAMESPACE || podNamespace() || "default",
    },
    tileNamespaces: [
      ...new Set(
        (env.TILE_NAMESPACES ?? "")
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean),
      ),
    ],
    infisical: readInfisical(env),
  };
}

function readInfisical(env: NodeJS.ProcessEnv): InfisicalConfig | undefined {
  const {
    INFISICAL_URL: url,
    INFISICAL_IDENTITY_ID: identityId,
    INFISICAL_TOKEN_FILE: tokenFile,
  } = env;
  if (!url && !identityId && !tokenFile) return undefined;
  if (!url || !identityId || !tokenFile)
    throw new Error(
      "INFISICAL_URL, INFISICAL_IDENTITY_ID and INFISICAL_TOKEN_FILE need each other",
    );
  if (!/^https?:\/\//.test(url))
    throw new Error(`INFISICAL_URL is not valid: ${url}`);
  return { url: url.replace(/\/+$/, ""), identityId, tokenFile };
}

function podNamespace(): string | undefined {
  try {
    return readFileSync(
      "/var/run/secrets/kubernetes.io/serviceaccount/namespace",
      "utf8",
    ).trim();
  } catch {
    return undefined;
  }
}
