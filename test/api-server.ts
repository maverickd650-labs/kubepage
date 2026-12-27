import { type ChildProcess, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { KubeConfig } from "@kubernetes/client-node";

/** Where etcd, kube-apiserver and kubectl are. Undefined if scripts/get-envtest.sh has not been run. */
export const binaries =
  process.env.KUBEBUILDER_ASSETS ??
  (existsSync(".envtest/etcd") ? ".envtest" : undefined);

/** A real Kubernetes API server with kubepage's CRDs installed. It has no nodes and runs nothing. */
export class ApiServer {
  #processes: ChildProcess[] = [];
  private constructor(
    readonly kubeConfig: KubeConfig,
    /** Signs in as the user `kubepage`, who may do nothing until a role says so. */
    readonly limitedKubeConfig: KubeConfig,
    private readonly dir: string,
    private readonly startApiServer: () => ChildProcess,
  ) {}

  static async start(): Promise<ApiServer> {
    if (!binaries) throw new Error("run scripts/get-envtest.sh first");
    const dir = await mkdtemp(join(tmpdir(), "kubepage-"));
    const [etcdPort, peerPort, port] = await freePorts(3);
    const etcd = `http://127.0.0.1:${etcdPort}`;
    const token = "test-admin";
    const key = join(dir, "sa.key");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    await writeFile(key, privateKey.export({ type: "pkcs1", format: "pem" }));
    await writeFile(
      join(dir, "tokens.csv"),
      `${token},admin,1,system:masters\nlimited,kubepage,2`,
    );

    const kubeConfig = new KubeConfig();
    const limitedKubeConfig = new KubeConfig();
    const api = new ApiServer(kubeConfig, limitedKubeConfig, dir, () =>
      spawn(
        join(binaries as string, "kube-apiserver"),
        [
          `--etcd-servers=${etcd}`,
          `--cert-dir=${dir}`,
          "--bind-address=127.0.0.1",
          `--secure-port=${port}`,
          `--service-account-key-file=${key}`,
          `--service-account-signing-key-file=${key}`,
          "--service-account-issuer=https://kubepage.test",
          `--token-auth-file=${join(dir, "tokens.csv")}`,
          "--authorization-mode=RBAC",
          "--service-cluster-ip-range=10.0.0.0/24",
          "--disable-admission-plugins=ServiceAccount",
        ],
        { stdio: "ignore" },
      ),
    );
    api.#processes.push(
      spawn(
        join(binaries, "etcd"),
        [
          `--data-dir=${join(dir, "etcd")}`,
          `--listen-client-urls=${etcd}`,
          `--advertise-client-urls=${etcd}`,
          `--listen-peer-urls=http://127.0.0.1:${peerPort}`,
        ],
        { stdio: "ignore" },
      ),
      api.startApiServer(),
    );

    const ca = await retry(
      async () => await readFile(join(dir, "apiserver.crt"), "utf8"),
    );
    const cluster = {
      name: "test",
      server: `https://127.0.0.1:${port}`,
      caData: Buffer.from(ca).toString("base64"),
      skipTLSVerify: false,
    };
    kubeConfig.loadFromClusterAndUser(cluster, { name: "admin", token });
    limitedKubeConfig.loadFromClusterAndUser(cluster, {
      name: "kubepage",
      token: "limited",
    });
    await writeFile(join(dir, "kubeconfig"), kubeConfig.exportConfig());
    await retry(async () => await api.installCrds());
    return api;
  }

  /** Creates the resource or changes it to match, the way Flux does. */
  async apply(resource: object): Promise<void> {
    await this.kubectl(
      ["apply", "--server-side", "--filename=-"],
      JSON.stringify(resource),
    );
  }

  async applyFile(path: string): Promise<void> {
    await this.kubectl(["apply", "--server-side", `--filename=${path}`]);
  }

  /** Sets the status, which nothing else does here: there is no kubelet to run the pods. */
  async applyStatus(resource: object): Promise<void> {
    await this.kubectl(
      ["apply", "--server-side", "--subresource=status", "--filename=-"],
      JSON.stringify(resource),
    );
  }

  async delete(resource: object): Promise<void> {
    await this.kubectl(["delete", "--filename=-"], JSON.stringify(resource));
  }

  /** Stops the API server while running `during`, then brings it back with the same data. */
  async outage(during: () => Promise<void>): Promise<void> {
    await end(this.#processes.pop());
    await during();
    this.#processes.push(this.startApiServer());
  }

  async stop(): Promise<void> {
    for (const process of this.#processes.reverse()) await end(process);
    await rm(this.dir, { recursive: true, force: true });
  }

  private async installCrds(): Promise<void> {
    await this.applyFile("config/crds");
    await this.kubectl([
      "wait",
      "--for=condition=Established",
      "--timeout=20s",
      "--filename=config/crds",
    ]);
  }

  // The Node client drops parts of a CRD's schema, such as enum and default, when it sends one.
  private async kubectl(args: string[], input = ""): Promise<void> {
    const child = spawn(
      join(binaries as string, "kubectl"),
      [`--kubeconfig=${join(this.dir, "kubeconfig")}`, ...args],
      {
        stdio: ["pipe", "ignore", "pipe"],
      },
    );
    let errors = "";
    child.stderr.on("data", (chunk) => {
      errors += chunk;
    });
    child.stdin.end(input);
    const code = await new Promise((resolve) => child.once("close", resolve));
    if (code !== 0) throw new Error(errors);
  }
}

export async function retry<T>(
  attempt: () => Promise<T>,
  seconds = 30,
): Promise<T> {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    try {
      return await attempt();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await sleep(100);
    }
  }
}

async function end(process: ChildProcess | undefined): Promise<void> {
  if (!process || process.exitCode !== null) return;
  const exited = new Promise((resolve) => process.once("exit", resolve));
  process.kill("SIGKILL");
  await exited;
}

async function freePorts(count: number): Promise<number[]> {
  const servers = await Promise.all(
    Array.from({ length: count }, async () => {
      const server = createServer().listen(0, "127.0.0.1");
      await new Promise((resolve) => server.once("listening", resolve));
      return server;
    }),
  );
  const ports = servers.map((server) => (server.address() as AddressInfo).port);
  await Promise.all(
    servers.map((server) => new Promise((resolve) => server.close(resolve))),
  );
  return ports;
}
