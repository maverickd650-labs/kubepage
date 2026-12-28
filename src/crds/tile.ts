import { type Static, type TOptional, Type } from "typebox";
import { apps } from "../server/widgets/apps";
import { address, choice, flag, icon, text } from "./fields";

type Apps = typeof apps;

const routeRef = Type.Object(
  {
    name: text(253),
    path: Type.Optional(
      Type.String({ pattern: "^/", maxLength: 1024, default: "/" }),
    ),
    scheme: Type.Optional(choice(["https", "http"], { default: "https" })),
  },
  {
    description:
      "Takes the link from the first hostname of an HTTPRoute in the Tile's namespace.",
  },
);

// Not Type.Record, which gives patternProperties. The API server doesn't take those.
const podLabels = Type.Unsafe<Record<string, string>>({
  description:
    "Shows the status of the pods in the Tile's namespace that carry all of these labels.",
  type: "object",
  minProperties: 1,
  maxProperties: 16,
  additionalProperties: Type.String({ maxLength: 63 }),
});

const widget = Type.Object(
  Object.fromEntries(
    Object.entries(apps).map(([name, { options }]) => [
      name,
      Type.Optional(options),
    ]),
  ) as { [Name in keyof Apps]: TOptional<Apps[Name]["options"]> },
  {
    description: "Shows live numbers from the app. Set exactly one.",
    minProperties: 1,
    maxProperties: 1,
  },
);

const statusCodes = Type.Unsafe<number | string>({
  anyOf: [{ type: "integer" }, { type: "string" }],
  "x-kubernetes-int-or-string": true,
  minimum: 100,
  maximum: 599,
  pattern: "^[1-5][0-9]{2}-[1-5][0-9]{2}$",
  maxLength: 7,
});

const monitor = Type.Object(
  {
    url: address("The address to ask."),
    upCodes: Type.Optional(
      Type.Array(statusCodes, {
        description:
          "The HTTP status codes that count as up, such as 404 or 200-299. The default includes asking to sign in (401, 403) and turning the check away (400, 429).",
        minItems: 1,
        maxItems: 16,
        default: ["200-403", 429],
        "x-kubernetes-validations": [
          {
            rule: "self.all(code, type(code) == int || int(code.substring(0, 3)) <= int(code.substring(4)))",
            message: "a range starts with its lowest code",
          },
        ],
      }),
    ),
    insecureSkipVerify: Type.Optional(
      flag("Accept any TLS certificate, such as a self-signed one."),
    ),
  },
  {
    description:
      "Shows whether an address answers. Use it for things without pods, or beside podLabels.",
  },
);

export const tileSpec = Type.Object(
  {
    dashboard: Type.Optional(
      text(253, {
        description: "Name of the Dashboard to appear on.",
        default: "home",
      }),
    ),
    group: text(100),
    name: Type.Optional(
      text(100, {
        description: "Shown on the page. Defaults to the name of the resource.",
      }),
    ),
    description: Type.Optional(Type.String({ maxLength: 500 })),
    icon: Type.Optional(
      icon(
        "A name such as plex or plex.svg from Dashboard Icons, sh-<name> from selfh.st/icons, si-<name> from Simple Icons, mdi-<name> from Material Design Icons, or a full address. The last two take a colour, as in si-plex-#e5a00d.",
      ),
    ),
    href: Type.Optional(
      address(
        "Address to open. Use routeRef instead for an app that has an HTTPRoute.",
      ),
    ),
    order: Type.Optional(
      Type.Integer({
        description:
          "Lower numbers come first. Tiles with the same order are sorted by name.",
        format: "int32",
        default: 0,
      }),
    ),
    routeRef: Type.Optional(routeRef),
    podLabels: Type.Optional(podLabels),
    widget: Type.Optional(widget),
    monitor: Type.Optional(monitor),
  },
  {
    "x-kubernetes-validations": [
      {
        rule: "!(has(self.href) && has(self.routeRef))",
        message: "set href or routeRef, not both",
      },
    ],
  },
);

export type TileSpec = Static<typeof tileSpec>;
