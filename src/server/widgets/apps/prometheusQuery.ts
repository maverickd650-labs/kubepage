import { Type } from "typebox";
import { choice, text, url } from "../../../crds/fields";
import { WidgetError } from "../request";
import { at, defineApp } from "./app";

export const prometheusQuery = defineApp({
  options: Type.Object(
    {
      url,
      queries: Type.Array(
        Type.Object({
          label: text(50),
          query: text(4096, {
            description:
              "Has to give a single number. A dash is shown if it gives none.",
          }),
          format: Type.Optional(
            choice(["number", "percent", "bytes", "duration"], {
              description:
                "What the number is. percent is out of 100, and duration is in seconds.",
              default: "number",
            }),
          ),
        }),
        {
          minItems: 1,
          maxItems: 4,
          "x-kubernetes-list-type": "map",
          "x-kubernetes-list-map-keys": ["label"],
        },
      ),
    },
    { description: "The answers to your own Prometheus queries." },
  ),
  labels: ({ queries }) => queries.map(({ label }) => label),
  read({ url, queries }, _, request) {
    return Promise.all(
      queries.map(async ({ query, format }) => {
        const { data } = await request(
          at(url, `/api/v1/query?query=${encodeURIComponent(query)}`),
        );
        const { resultType, result } = data;
        if (result.length === 0) return null;
        // A scalar is one [time, value] pair, a vector is a list of series that each have one.
        if (resultType === "vector" && result.length > 1)
          throw new WidgetError("A query gave more than one number");
        const value = Number(
          resultType === "vector" ? result[0].value[1] : result[1],
        );
        // Dividing by zero, for example.
        if (!Number.isFinite(value)) return null;
        if (format === "percent") return { percent: value };
        if (format === "bytes") return { bytes: value };
        return format === "duration" ? { seconds: value } : value;
      }),
    );
  },
});
