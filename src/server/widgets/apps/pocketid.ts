import { Type } from "typebox";
import { apiKeySecretRef, url } from "../../../crds/fields";
import { at, defineApp, number } from "./app";

export const pocketid = defineApp({
  options: Type.Object(
    { url, apiKeySecretRef },
    {
      description:
        "Users, groups, clients and sign-ins in the last 24 hours, from Pocket ID 3 or later.",
    },
  ),
  labels: ["Users", "Groups", "Clients", "Sign-ins (24h)"],
  async read({ url }, { key }, request) {
    const count = async (path: string, query = "") => {
      // Asks for one item, only to learn how many there are.
      const address = at(url, `/api/admin/${path}?pagination[limit]=1${query}`);
      return number(
        (await request(address, { headers: { "X-API-Key": key } })).pagination
          .totalItems,
      );
    };
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    // With a passkey, with a login code, and approved on another device.
    const signIns = ["SIGN_IN", "TOKEN_SIGN_IN", "REMOTE_SIGN_IN"]
      .map((event) => `&filters[event]=${event}`)
      .join("");
    return Promise.all([
      count("users"),
      count("user-groups"),
      count("clients"),
      count("audit-logs", `&from=${since}${signIns}`),
    ]);
  },
});
