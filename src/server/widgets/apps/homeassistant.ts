import { Type } from "typebox";
import { apiKeySecretRef, url } from "../../../crds/fields";
import { at, bearer, defineApp, number } from "./app";

export const homeassistant = defineApp({
  options: Type.Object(
    { url, apiKeySecretRef },
    {
      description:
        "People at home, and lights and switches that are on. The token has to be an administrator's.",
    },
  ),
  labels: ["People home", "Lights on", "Switches on"],
  async read({ url }, { key }, request) {
    const count = (domain: string, state: string) =>
      `[states.${domain} | selectattr("state", "eq", "${state}") | list | count, states.${domain} | list | count]`;
    const template = `{{ [${count("person", "home")}, ${count("light", "on")}, ${count("switch", "on")}] | to_json }}`;
    const counts = await request(at(url, "/api/template"), {
      ...bearer(key),
      body: { template },
    });
    // Everything returned here goes to every browser.
    if (counts.length !== 3) throw new Error("expected three counts");
    return counts.map(
      ([some, all]: unknown[]) => `${number(some)} / ${number(all)}`,
    );
  },
});
