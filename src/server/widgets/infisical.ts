// biome-ignore-all lint/suspicious/noExplicitAny: Infisical answers with any JSON, and a field that is not there counts as an error
import { readFile } from "node:fs/promises";
import type { InfisicalConfig } from "../config";
import { RefusedError, type Request, WidgetError } from "./request";

/**
 * Asks Infisical, logged in with Kubernetes Auth.
 *
 * The address comes from the installation and never from a Tile, whose author could otherwise have the service account
 * token sent to an address of their own.
 */
export class Infisical {
  /** Kept for as long as it lasts, because every login ends up in Infisical's audit log. */
  #access?: { token: string; until: number };

  constructor(private readonly config: InfisicalConfig) {}

  /**
   * With `retry`, a refused access token is replaced once, in case it was revoked. Infisical refuses what the identity
   * may not see in the same way, so set it only on a request that every identity may make.
   */
  async get(
    path: string,
    request: Request,
    { retry = false } = {},
  ): Promise<any> {
    const ask = (token: string) =>
      request(this.config.url + path, {
        headers: { Authorization: `Bearer ${token}` },
      });
    const kept = this.#access;
    if (!kept || Date.now() >= kept.until)
      return ask(await this.#login(request));
    try {
      return await ask(kept.token);
    } catch (error) {
      if (!retry || !(error instanceof RefusedError)) throw error;
      return ask(await this.#login(request));
    }
  }

  async #login(request: Request): Promise<string> {
    const { url, identityId, tokenFile } = this.config;
    let jwt: string;
    try {
      // Read every time, because Kubernetes replaces it before it expires.
      jwt = (await readFile(tokenFile, "utf8")).trim();
    } catch (cause) {
      throw new WidgetError(
        "There is no service account token to log in with",
        {
          cause,
        },
      );
    }
    let answer: any;
    try {
      answer = await request(`${url}/api/v1/auth/kubernetes-auth/login`, {
        body: { identityId, jwt },
      });
    } catch (error) {
      if (error instanceof RefusedError)
        throw new WidgetError("Infisical refused the login", { cause: error });
      throw error;
    }
    const { accessToken, expiresIn } = answer;
    if (typeof accessToken !== "string" || typeof expiresIn !== "number")
      throw new Error("expected an access token");
    // Not to the end, so that it can't expire halfway through a read.
    this.#access = {
      token: accessToken,
      until: Date.now() + expiresIn * 1000 * 0.9,
    };
    return accessToken;
  }
}
