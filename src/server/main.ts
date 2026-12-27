import { KubeConfig } from "@kubernetes/client-node";
import { readConfig } from "./config";
import { log } from "./log";
import { startServer } from "./server";

const config = readConfig(process.env);
const kubeConfig = new KubeConfig();
kubeConfig.loadFromDefault();

const server = await startServer(kubeConfig, config);
log("info", "Listening", { ...config, port: server.port });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    log("info", "Stopping", { signal });
    await server.stop();
    process.exit(0);
  });
}
