import { readFileSync } from "node:fs";

export interface Config {
  port: number;
  dashboard: { namespace: string; name: string };
  /** Namespaces to read Tiles from. Empty means all of them. */
  tileNamespaces: string[];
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
  };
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
