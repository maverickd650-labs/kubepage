// The fields that more than one resource or widget has.
import { type TSchemaOptions, Type } from "typebox";

const maxAddressLength = 2048;
const labelPattern = "^[a-z0-9]([-a-z0-9]*[a-z0-9])?$";
const subdomainPattern = "^[a-z0-9]([-.a-z0-9]*[a-z0-9])?$";

export const address = (description?: string) =>
  Type.String({
    ...(description && { description }),
    pattern: "^https?://",
    maxLength: maxAddressLength,
  });

export const secureAddress = (description: string) =>
  Type.String({
    description,
    pattern: "^https://",
    maxLength: maxAddressLength,
  });

export const icon = (description: string) =>
  Type.String({ description, maxLength: maxAddressLength });

/** Text shown on the page, such as a name or a heading. */
export const text = (maxLength: number, options: TSchemaOptions = {}) =>
  Type.String({ ...options, minLength: 1, maxLength });

export const flag = (description: string, value = false) =>
  Type.Boolean({ description, default: value });

/** One of a few words. */
export const choice = <const Value extends string>(
  values: Value[],
  options: TSchemaOptions = {},
) => Type.Enum(values, { ...options, type: "string" });

/** The name of a resource. */
export const resourceName = (description?: string) =>
  Type.String({
    ...(description && { description }),
    minLength: 1,
    pattern: subdomainPattern,
    maxLength: 253,
  });

export const namespace = (options: TSchemaOptions) =>
  Type.String({ ...options, pattern: labelPattern, maxLength: 63 });

const secretKey = (options: TSchemaOptions = {}) =>
  Type.String({
    ...options,
    minLength: 1,
    pattern: "^[-._a-zA-Z0-9]+$",
    maxLength: 253,
  });

const secretNamespace = namespace({
  description: "Where the Secret is. The Tile's own namespace when left out.",
});

/** The address of an app. */
export const url = address(
  "Address that kubepage can reach, such as http://app.namespace.svc:8080.",
);

export const apiKeySecretRef = Type.Object(
  {
    name: resourceName(),
    namespace: Type.Optional(secretNamespace),
    key: secretKey(),
  },
  {
    description:
      "The Secret that holds the API key. kubepage must be allowed to read it.",
  },
);

export const credentialsSecretRef = (description: string) =>
  Type.Object(
    {
      name: resourceName(),
      namespace: Type.Optional(secretNamespace),
      usernameKey: Type.Optional(secretKey({ default: "username" })),
      passwordKey: Type.Optional(secretKey({ default: "password" })),
    },
    { description },
  );
