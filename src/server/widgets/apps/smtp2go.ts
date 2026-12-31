import { Type } from "typebox";
import { apiKeySecretRef, choice } from "../../../crds/fields";
import { defineApp, number } from "./app";

export const smtp2go = defineApp({
  options: Type.Object(
    {
      region: Type.Optional(
        choice(["us", "eu", "eu2", "au"], {
          description:
            "Which of SMTP2GO's API servers to ask. eu2 is hosted only in the European Economic Area. SMTP2GO picks the nearest when left out.",
        }),
      ),
      apiKeySecretRef,
    },
    {
      description:
        "Emails sent and left in the current monthly cycle of an SMTP2GO account. The API key only needs permission for /stats/email_cycle.",
    },
  ),
  labels: ["Sent", "Left"],
  async read({ region }, { key }, request) {
    const host = region ? `${region}-api` : "api";
    const { data } = await request(
      `https://${host}.smtp2go.com/v3/stats/email_cycle`,
      // SMTP2GO only answers to POST, which an empty body makes this.
      { headers: { "X-Smtp2go-Api-Key": key }, body: {} },
    );
    return [data.cycle_used, data.cycle_remaining].map(number);
  },
});
