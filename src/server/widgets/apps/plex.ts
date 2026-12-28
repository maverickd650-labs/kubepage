// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import { Type } from "typebox";
import { apiKeySecretRef, url } from "../../../crds/fields";
import { WidgetError } from "../request";
import { at, defineApp, number, sum } from "./app";

/** Each library takes a request of its own, so an answer that lists thousands could stop the server. */
const maxLibraries = 100;

export const plex = defineApp({
  options: Type.Object(
    { url, apiKeySecretRef },
    {
      description: "Active streams, and the number of films, shows and albums.",
    },
  ),
  labels: ["Streams", "Movies", "TV shows", "Albums"],
  async read({ url }, { key }, request) {
    const get = async (path: string) =>
      (await request(at(url, path), { headers: { "X-Plex-Token": key } }))
        .MediaContainer;
    const [sessions, sections] = await Promise.all([
      get("/status/sessions"),
      get("/library/sections"),
    ]);
    const libraries = sections.Directory ?? [];
    if (libraries.length > maxLibraries)
      throw new WidgetError("Too many libraries");
    const count = async (type: string, query = "") =>
      sum(
        await Promise.all(
          libraries
            .filter((section: any) => section.type === type)
            .map(async (section: any) => {
              // Asks for no items, only how many there are.
              const page = `X-Plex-Container-Start=0&X-Plex-Container-Size=0${query}`;
              return (
                await get(
                  `/library/sections/${encodeURIComponent(section.key)}/all?${page}`,
                )
              ).totalSize;
            }),
        ),
      );
    const album = "&type=9";
    return [
      number(sessions.size),
      ...(await Promise.all([
        count("movie"),
        count("show"),
        count("artist", album),
      ])),
    ];
  },
});
