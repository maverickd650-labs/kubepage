// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import { Type } from "typebox";
import { url } from "../../../crds/fields";
import { at, defineApp, sum } from "./app";

export const prometheus = defineApp({
  options: Type.Object(
    { url },
    { description: "Scrape targets that are up, down and in total." },
  ),
  labels: ["Targets up", "Targets down", "Targets total"],
  async read({ url }, _, request) {
    // The list of targets would say the same, but runs to megabytes in a cluster.
    const query = encodeURIComponent('count_values("up", up)');
    const { data } = await request(at(url, `/api/v1/query?query=${query}`));
    const count = (up: string) =>
      sum(
        data.result
          .filter(({ metric }: any) => metric.up === up)
          .map(({ value }: any) => Number(value[1])),
      );
    return [count("1"), count("0"), count("1") + count("0")];
  },
});
