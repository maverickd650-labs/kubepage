import { Type } from "typebox";
import { apiKeySecretRef, url } from "../../../crds/fields";
import { at, defineApp, number } from "./app";

export const paperlessngx = defineApp({
  options: Type.Object(
    { url, apiKeySecretRef },
    { description: "Documents in the inbox and in total." },
  ),
  labels: ["Inbox", "Total"],
  async read({ url }, { key }, request) {
    const stats = await request(at(url, "/api/statistics/"), {
      headers: { Authorization: `Token ${key}` },
    });
    // There is no inbox count until a tag is marked as the inbox tag.
    return [
      stats.documents_inbox == null ? null : number(stats.documents_inbox),
      number(stats.documents_total),
    ];
  },
});
