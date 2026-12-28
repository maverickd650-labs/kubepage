// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import { Type } from "typebox";
import { apiKeySecretRef, text, url } from "../../../crds/fields";
import { WidgetError } from "../request";
import { at, bearer, defineApp, sum } from "./app";

export const filebrowser = defineApp({
  options: Type.Object(
    {
      url,
      apiKeySecretRef,
      source: Type.Optional(
        text(253, {
          description:
            "Name of one source to show. Leave out to add up all that the key can see.",
        }),
      ),
    },
    { description: "Disk space, from File Browser Quantum." },
  ),
  labels: ["Available", "Used", "Total"],
  async read({ url, source }, { key }, request) {
    const all = await request(at(url, "/api/settings/sources"), bearer(key));
    if (source !== undefined && !Object.hasOwn(all, source))
      throw new WidgetError("The key can't see that source");
    const sources: any[] =
      source === undefined ? Object.values(all) : [all[source]];
    if (sources.length === 0)
      throw new WidgetError("The key can't see any source");
    // "used" would be the size of the indexed files, not of everything on the disk.
    const used = sum(sources.map(({ usedAlt }) => usedAlt));
    const total = sum(sources.map(({ total }) => total));
    return [total - used, used, total].map((bytes) => ({ bytes }));
  },
});
