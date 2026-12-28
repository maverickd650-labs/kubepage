// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import { Type } from "typebox";
import { apiKeySecretRef, url } from "../../../crds/fields";
import { at, bearer, defineApp, number, sum } from "./app";

export const linkwarden = defineApp({
  options: Type.Object(
    { url, apiKeySecretRef },
    { description: "Links, collections and tags." },
  ),
  labels: ["Links", "Collections", "Tags"],
  async read({ url }, { key }, request) {
    const countTags = async () => {
      let count = 0;
      let cursor: unknown;
      // 50 at a time. The limit only guards against a cursor that never ends.
      for (let page = 0; page < 100; page++) {
        const query =
          cursor === undefined
            ? ""
            : `?cursor=${encodeURIComponent(String(cursor))}`;
        const { data } = await request(
          at(url, `/api/v1/tags${query}`),
          bearer(key),
        );
        count += number(data.tags.length);
        if (data.nextCursor == null) break;
        cursor = data.nextCursor;
      }
      return count;
    };
    const [{ response: collections }, tags] = await Promise.all([
      request(at(url, "/api/v1/collections"), bearer(key)),
      countTags(),
    ]);
    return [
      sum(collections.map((collection: any) => collection._count.links)),
      number(collections.length),
      tags,
    ];
  },
});
