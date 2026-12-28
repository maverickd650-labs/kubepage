// What each app's file is made with.
import type { Static, TSchema } from "typebox";
import type { WidgetValue } from "../../../shared/page";
import type { ExternalSecretReader } from "../api-server";
import type { Request } from "../request";

export interface Secrets {
  /** From apiKeySecretRef. Empty when the Tile has none. */
  key: string;
  /** From credentialsSecretRef. */
  username: string;
  password: string;
}

/** How to read an app that a Tile's widget can name. */
export interface App<Options extends TSchema = TSchema> {
  /** What a Tile sets for it. Part of the Tile's resource definition, so the API server checks it. */
  options: Options;
  /** Shown under the values, in the same order. */
  labels: string[] | ((options: Static<Options>) => string[]);
  /** Set if it uses listExternalSecrets, so that the Tile can say when kubepage may not. */
  listsExternalSecrets?: true;
  read(
    options: Static<Options>,
    secrets: Secrets,
    request: Request,
    listExternalSecrets: ExternalSecretReader,
  ): Promise<WidgetValue[]>;
}

/** Lets TypeScript take the type of the options from their schema. */
export const defineApp = <Options extends TSchema>(app: App<Options>) => app;

export const at = (url: string, path: string) => url.replace(/\/+$/, "") + path;

export const bearer = (key: string) => ({
  headers: { Authorization: `Bearer ${key}` },
});

export function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error("expected a number");
  return value;
}

export function sum(values: unknown[]): number {
  return values.map(number).reduce((total, value) => total + value, 0);
}
