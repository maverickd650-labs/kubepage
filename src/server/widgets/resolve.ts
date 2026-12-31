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

/** Why a widget can't be read. No problem means that something is still being looked up. */
interface Blocked {
  problem?: Problem;
}

export function resolveWidget(
  { metadata, spec }: TileResource,
  readSecret: SecretReader,
  listExternalSecrets: ExternalSecretReader,
  /** Undefined while that is not known yet. */
  mayListExternalSecrets: () => boolean | undefined,
): ResolvedWidget | undefined {
  const [name, options] = Object.entries(spec.widget ?? {})[0] ?? [];
  const app = findApp(name);
  if (!app || !options) return undefined;
  const labels =
    typeof app.labels === "function" ? app.labels(options) : app.labels;

  const forbidden =
    app.listsExternalSecrets && checkPermission(mayListExternalSecrets());
  if (forbidden) return { labels, fingerprint: "", ...forbidden };

  const found = readSecrets(options, metadata?.namespace ?? "", readSecret);
  if (!("secrets" in found)) return { labels, fingerprint: "", ...found };
  const { secrets } = found;
  return {
    labels,
    fingerprint: JSON.stringify([name, options, secrets]),
    read: (request) => app.read(options, secrets, request, listExternalSecrets),
  };
}

/** A name this version doesn't know can only come from a newer resource definition. */
function findApp(name = ""): App | undefined {
  return Object.hasOwn(apps, name)
    ? (apps[name as keyof typeof apps] as App)
    : undefined;
}

/** Undefined if kubepage may list ExternalSecrets. */
function checkPermission(allowed: boolean | undefined): Blocked | undefined {
  if (allowed) return undefined;
  if (allowed === undefined) return {};
  const message =
    "kubepage is not allowed to list ExternalSecrets in every namespace. The chart gives that permission with listExternalSecrets: true.";
  return { problem: { reason: "ExternalSecretsForbidden", message } };
}

/** Reads every key that the options refer to, up to the first that can't be read. */
function readSecrets(
  options: object,
  tileNamespace: string,
  readSecret: SecretReader,
): { secrets: Secrets } | Blocked {
  const secrets: Secrets = { key: "", username: "", password: "" };
  for (const [field, ref] of Object.entries(refs(options))) {
    const secret = readSecret(ref.namespace ?? tileNamespace, ref.name);
    if (!secret) return {};
    if ("problem" in secret) return { problem: secret.problem };
    const value = readKey(secret.data, ref.key);
    if (!value) {
      const message = `Secret ${ref.name} has no value under the key ${ref.key}.`;
      return { problem: { reason: "SecretKeyNotFound", message } };
    }
    secrets[field as keyof Secrets] = value;
  }
  return { secrets };
}

function readKey(
  data: Record<string, string>,
  key: string,
): string | undefined {
  // A key such as constructor would otherwise find what every object inherits.
  if (!Object.hasOwn(data, key)) return undefined;
  // Files made with an editor or echo end in a newline, which is never part of the key.
  return data[key]?.trim();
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
