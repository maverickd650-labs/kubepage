import { Type } from "typebox";
import { apiKeySecretRef, choice, url } from "../../../crds/fields";
import { at, defineApp, number } from "./app";

interface Shown {
  label: string;
  field: string;
  unit?: "bytes" | "seconds";
}

type Stat = keyof typeof stats;

const stats = {
  scenes: { label: "Scenes", field: "scene_count" },
  sceneSize: { label: "Scenes size", field: "scenes_size", unit: "bytes" },
  sceneDuration: {
    label: "Scenes duration",
    field: "scenes_duration",
    unit: "seconds",
  },
  images: { label: "Images", field: "image_count" },
  imageSize: { label: "Images size", field: "images_size", unit: "bytes" },
  galleries: { label: "Galleries", field: "gallery_count" },
  performers: { label: "Performers", field: "performer_count" },
  studios: { label: "Studios", field: "studio_count" },
  groups: { label: "Groups", field: "group_count" },
  tags: { label: "Tags", field: "tag_count" },
  playCount: { label: "Plays", field: "total_play_count" },
  playDuration: {
    label: "Time played",
    field: "total_play_duration",
    unit: "seconds",
  },
} satisfies Record<string, Shown>;

const defaults: Stat[] = ["scenes", "images", "galleries", "performers"];

export const stash = defineApp({
  options: Type.Object(
    {
      url,
      apiKeySecretRef: Type.Optional(apiKeySecretRef),
      show: Type.Optional(
        Type.Array(choice(Object.keys(stats) as Stat[]), {
          description: "Which numbers to show, in this order.",
          minItems: 1,
          maxItems: 4,
          "x-kubernetes-list-type": "set",
          default: defaults,
        }),
      ),
    },
    { description: "Up to four numbers about the library." },
  ),
  labels: ({ show = defaults }) => show.map((name) => stats[name].label),
  async read({ url, show = defaults }, { key }, request) {
    const { data } = await request(at(url, "/graphql"), {
      headers: key ? { ApiKey: key } : {},
      body: {
        query: `{ stats { ${show.map((name) => stats[name].field).join(" ")} } }`,
      },
    });
    return show.map((name) => {
      const { field, unit }: Shown = stats[name];
      const value = number(data.stats[field]);
      if (unit === "bytes") return { bytes: value };
      return unit === "seconds" ? { seconds: value } : value;
    });
  },
});
