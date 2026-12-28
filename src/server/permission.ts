import {
  AuthorizationV1Api,
  type KubeConfig,
  type V1ResourceAttributes,
} from "@kubernetes/client-node";
import { type Delays, usualDelays } from "./delays";
import { log } from "./log";
import { describeError } from "./resources";

/**
 * Asks the API server whether kubepage may do something, without doing it.
 *
 * Only while a Tile needs the answer. A permission that is given or taken away
 * is noticed as soon as a changed Secret would be.
 */
export class Permission {
  readonly #api: AuthorizationV1Api;
  #allowed: boolean | undefined;
  #used = false;
  /** The check that is running or waiting to run again. */
  #check: { timer?: NodeJS.Timeout } | undefined;

  constructor(
    kubeConfig: KubeConfig,
    private readonly action: V1ResourceAttributes,
    private readonly onChange: () => void,
    private readonly delays: Delays = usualDelays,
  ) {
    this.#api = kubeConfig.makeApiClient(AuthorizationV1Api);
  }

  /** Undefined while the API server has not answered yet. */
  readonly allowed = (): boolean | undefined => {
    this.#used = true;
    if (!this.#check) {
      this.#check = {};
      void this.#ask(this.#check);
    }
    return this.#allowed;
  };

  /** Stops asking if nothing has needed the answer since the last call. */
  prune(): void {
    if (!this.#used) this.stop();
    this.#used = false;
  }

  stop(): void {
    clearTimeout(this.#check?.timer);
    this.#check = undefined;
    this.#allowed = undefined;
  }

  async #ask(check: { timer?: NodeJS.Timeout }): Promise<void> {
    let allowed = this.#allowed;
    try {
      const { status } = await this.#api.createSelfSubjectAccessReview({
        body: { spec: { resourceAttributes: this.action } },
      });
      allowed = status?.allowed ?? false;
    } catch (error) {
      // Every account may ask this unless the cluster's defaults were changed. Then only trying it can tell.
      if ((error as { code?: unknown } | undefined)?.code === 403)
        allowed = true;
      // Otherwise the API server is having trouble, and its last answer still counts.
      else
        log("warn", "Can't check a permission, will keep trying", {
          resource: this.action.resource,
          error: describeError(error),
        });
    }
    if (this.#check !== check) return;
    check.timer = setTimeout(
      () => void this.#ask(check),
      allowed ? this.delays.secretRefresh : this.delays.secretRetry,
    );
    if (allowed === this.#allowed) return;
    this.#allowed = allowed;
    this.onChange();
  }
}
