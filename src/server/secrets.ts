import { CoreV1Api, type KubeConfig } from "@kubernetes/client-node";
import { type Delays, usualDelays } from "./delays";
import { log } from "./log";
import type { Problem } from "./resolve-tile";
import { describeError } from "./resources";

export type Secret = { data: Record<string, string> } | { problem: Problem };

/** Undefined while the Secret has not been read yet. */
export type SecretReader = (
  namespace: string,
  name: string,
) => Secret | undefined;

interface Entry {
  secret?: Secret;
  timer?: NodeJS.Timeout;
}

/**
 * Reads single Secrets, and only those that a Tile names.
 *
 * Watching them would need permission to list every Secret in the namespace,
 * so a changed value is picked up within a minute instead.
 */
export class SecretStore {
  readonly #api: CoreV1Api;
  readonly #entries = new Map<string, Entry>();
  #used = new Set<string>();
  #stopped = false;

  constructor(
    kubeConfig: KubeConfig,
    private readonly onChange: () => void,
    private readonly delays: Delays = usualDelays,
  ) {
    this.#api = kubeConfig.makeApiClient(CoreV1Api);
  }

  readonly read: SecretReader = (namespace, name) => {
    const id = `${namespace}/${name}`;
    this.#used.add(id);
    let entry = this.#entries.get(id);
    if (!entry) {
      entry = {};
      this.#entries.set(id, entry);
      void this.#load(namespace, name, entry);
    }
    return entry.secret;
  };

  /** Forgets every Secret that has not been read since the last call. */
  prune(): void {
    for (const [id, { timer }] of this.#entries) {
      if (this.#used.has(id)) continue;
      clearTimeout(timer);
      this.#entries.delete(id);
    }
    this.#used = new Set();
  }

  stop(): void {
    this.#stopped = true;
    for (const { timer } of this.#entries.values()) clearTimeout(timer);
  }

  async #load(namespace: string, name: string, entry: Entry): Promise<void> {
    const before = JSON.stringify(entry.secret);
    let delay = this.delays.secretRetry;
    try {
      const { data = {} } = await this.#api.readNamespacedSecret({
        namespace,
        name,
      });
      const decode = ([key, value]: [string, string]) => [
        key,
        Buffer.from(value, "base64").toString("utf8"),
      ];
      entry.secret = {
        data: Object.fromEntries(Object.entries(data).map(decode)),
      };
      delay = this.delays.secretRefresh;
    } catch (error) {
      const code = (error as { code?: unknown } | undefined)?.code;
      if (code === 404) {
        entry.secret = {
          problem: {
            reason: "SecretNotFound",
            message: `There is no Secret named ${name} in namespace ${namespace}.`,
          },
        };
      } else if (code === 403) {
        entry.secret = {
          problem: {
            reason: "SecretForbidden",
            message: `kubepage is not allowed to read Secret ${name} in namespace ${namespace}.`,
          },
        };
      } else {
        // The API server is having trouble. What was read before still counts.
        log("warn", "Can't read a Secret, will keep trying", {
          secret: `${namespace}/${name}`,
          error: describeError(error),
        });
      }
    }
    if (this.#stopped || this.#entries.get(`${namespace}/${name}`) !== entry)
      return;
    entry.timer = setTimeout(
      () => void this.#load(namespace, name, entry),
      delay,
    );
    if (JSON.stringify(entry.secret) !== before) this.onChange();
  }
}
