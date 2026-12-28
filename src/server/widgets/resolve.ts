import type { WidgetValue } from "../../shared/page";
import type { TileResource } from "../kinds";
import type { Problem } from "../resolve-tile";
import type { SecretReader } from "../secrets";
import type { ExternalSecretReader } from "./api-server";
import { apps } from "./apps";
import type { App, Secrets } from "./apps/app";
import type { Source } from "./poller";

export interface ResolvedWidget extends Source<WidgetValue[]> {
  labels: string[];
  problem?: Problem;
}

interface Ref {
  name: string;
  namespace?: string;
  key: string;
}

export function resolveWidget(
  { metadata, spec }: TileResource,
  readSecret: SecretReader,
  listExternalSecrets: ExternalSecretReader,
  /** Undefined while that is not known yet. */
  mayListExternalSecrets: () => boolean | undefined,
): ResolvedWidget | undefined {
  const [name, options] = Object.entries(spec.widget ?? {})[0] ?? [];
  // A name this version doesn't know can only come from a newer resource definition.
  if (!name || !options || !Object.hasOwn(apps, name)) return undefined;
  const app = apps[name as keyof typeof apps] as App;
  const labels =
    typeof app.labels === "function" ? app.labels(options) : app.labels;

  if (app.listsExternalSecrets) {
    const allowed = mayListExternalSecrets();
    if (allowed === undefined) return { labels, fingerprint: "" };
    if (!allowed) {
      const message =
        "kubepage is not allowed to list ExternalSecrets in every namespace. The chart gives that permission with listExternalSecrets: true.";
      return {
        labels,
        fingerprint: "",
        problem: { reason: "ExternalSecretsForbidden", message },
      };
    }
  }

  const secrets: Secrets = { key: "", username: "", password: "" };
  for (const [field, ref] of Object.entries(refs(options))) {
    const secret = readSecret(
      ref.namespace ?? metadata?.namespace ?? "",
      ref.name,
    );
    if (!secret) return { labels, fingerprint: "" };
    if ("problem" in secret)
      return { labels, fingerprint: "", problem: secret.problem };
    // Files made with an editor or echo end in a newline, which is never part of the key.
    // A key such as constructor would otherwise find what every object inherits.
    const value = Object.hasOwn(secret.data, ref.key)
      ? secret.data[ref.key]?.trim()
      : undefined;
    if (!value) {
      const message = `Secret ${ref.name} has no value under the key ${ref.key}.`;
      return {
        labels,
        fingerprint: "",
        problem: { reason: "SecretKeyNotFound", message },
      };
    }
    secrets[field as keyof Secrets] = value;
  }
  return {
    labels,
    fingerprint: JSON.stringify([name, options, secrets]),
    read: (request) => app.read(options, secrets, request, listExternalSecrets),
  };
}

function refs(options: object): Partial<Record<keyof Secrets, Ref>> {
  if ("apiKeySecretRef" in options)
    return { key: options.apiKeySecretRef as Ref };
  if ("credentialsSecretRef" in options) {
    const {
      name,
      namespace,
      usernameKey = "username",
      passwordKey = "password",
    } = options.credentialsSecretRef as {
      name: string;
      namespace?: string;
      usernameKey?: string;
      passwordKey?: string;
    };
    return {
      username: { name, namespace, key: usernameKey },
      password: { name, namespace, key: passwordKey },
    };
  }
  return {};
}
