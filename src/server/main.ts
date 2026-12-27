import { KubeConfig } from "@kubernetes/client-node";
import { readConfig } from "./config";
import { log } from "./log";
import { startServer } from "./server";

const config = readConfig(process.env);
const kubeConfig = new KubeConfig();
kubeConfig.loadFromDefault();

const server = await startServer(kubeConfig, config);
const { infisical, ...logged } = config;
log("info", "Listening", {
  ...logged,
  port: server.port,
  // Without the identity, which may come from a Secret.
  infisical: infisical?.url,
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    log("info", "Stopping", { signal });
    await server.stop();
    process.exit(0);
  });
}
