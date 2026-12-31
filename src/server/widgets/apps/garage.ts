import { Type } from "typebox";
import { apiKeySecretRef, url } from "../../../crds/fields";
import { WidgetError } from "../request";
import { at, bearer, defineApp, number } from "./app";

export const garage = defineApp({
  options: Type.Object(
    { url, apiKeySecretRef },
    {
      description:
        "Buckets, objects, their size and the space left, from the admin API of Garage 2.3 or later. The size is before compression, deduplication and replication.",
    },
  ),
  labels: ["Buckets", "Objects", "Used", "Available"],
  async read({ url }, { key }, request) {
    const answer = await request(
      at(url, "/v2/GetClusterStatistics"),
      bearer(key),
    );
    // Older versions only give a text to read.
    if (answer.bucketCount === undefined && answer.freeform !== undefined)
      throw new WidgetError("Needs Garage 2.3 or later");
    // Garage leaves out what it does not know, such as the objects when there are 1000 buckets or more.
    const optional = (value: unknown) =>
      value === undefined ? null : number(value);
    const bytes = (value: unknown) =>
      value === undefined ? null : { bytes: number(value) };
    return [
      number(answer.bucketCount),
      optional(answer.totalObjectCount),
      bytes(answer.totalObjectBytes),
      bytes(answer.dataAvail),
    ];
  },
});
