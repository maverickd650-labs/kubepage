import type { TileResource } from "../kinds";
import type { Problem } from "../resolve-tile";
import type { SecretReader } from "../secrets";
import { type App, apps, type Secrets } from "./apps";
import type { Request } from "./request";

export interface ResolvedWidget {
  labels: string[];
  /** Changes when the settings or a secret value do. Holds secret values, so it must not be logged. */
  fingerprint: string;
  /** Left out while a Secret is missing or has not been read yet. */
  read?: (request: Request) => ReturnType<App<never>["read"]>;
  problem?: Problem;
}

interface Ref {
  name: string;
  key: string;
}

export function resolveWidget({ metadata, spec }: TileResource, readSecret: SecretReader): ResolvedWidget | undefined {
  const [name, options] = Object.entries(spec.widget ?? {})[0] ?? [];
  // A name this version doesn't know can only come from a newer resource definition.
  if (!name || !options || !Object.hasOwn(apps, name)) return undefined;
  const app = apps[name as keyof typeof apps] as App<typeof options>;
  const { labels } = app;

  const secrets: Secrets = { key: "", username: "", password: "" };
  for (const [field, ref] of Object.entries(refs(options))) {
    const secret = readSecret(metadata?.namespace ?? "", ref.name);
    if (!secret) return { labels, fingerprint: "" };
    if ("problem" in secret) return { labels, fingerprint: "", problem: secret.problem };
    // Files made with an editor or echo end in a newline, which is never part of the key.
    const value = secret.data[ref.key]?.trim();
    if (!value) {
      const message = `Secret ${ref.name} has no value under the key ${ref.key}.`;
      return { labels, fingerprint: "", problem: { reason: "SecretKeyNotFound", message } };
    }
    secrets[field as keyof Secrets] = value;
  }
  return {
    labels,
    fingerprint: JSON.stringify([name, options, secrets]),
    read: (request) => app.read(options, secrets, request),
  };
}

function refs(options: object): Partial<Record<keyof Secrets, Ref>> {
  if ("apiKeySecretRef" in options) return { key: options.apiKeySecretRef as Ref };
  if ("credentialsSecretRef" in options) {
    const { name, usernameKey = "username", passwordKey = "password" } = options.credentialsSecretRef as {
      name: string;
      usernameKey?: string;
      passwordKey?: string;
    };
    return { username: { name, key: usernameKey }, password: { name, key: passwordKey } };
  }
  return {};
}
