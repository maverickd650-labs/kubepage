// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import { Type } from "typebox";
import { address, apiKeySecretRef, flag } from "../../../crds/fields";
import { at, defineApp, number } from "./app";

export const unifi = defineApp({
  options: Type.Object(
    {
      url: address("Address of the console, such as https://192.168.1.1."),
      apiKeySecretRef,
      site: Type.Optional(
        Type.String({
          description:
            "The site's name as it appears in the console's address.",
          pattern: "^[a-z0-9]{1,32}$",
          default: "default",
        }),
      ),
      insecureSkipVerify: Type.Optional(
        flag(
          "Accept any TLS certificate. UniFi consoles come with a self-signed one.",
        ),
      ),
    },
    {
      description:
        "Uptime, internet connection and clients, from a UniFi OS console.",
    },
  ),
  labels: ["Uptime", "WAN", "LAN users", "WLAN users"],
  async read({ url, site = "default", insecureSkipVerify }, { key }, request) {
    const { data } = await request(
      at(url, `/proxy/network/api/s/${site}/stat/health`),
      {
        headers: { "X-API-KEY": key },
        insecureSkipVerify,
      },
    );
    const part = (name: string) =>
      data.find(({ subsystem }: any) => subsystem === name) ?? {};
    // Left out for a kind of network that the console does not manage.
    const users = (name: string) =>
      part(name).num_user == null ? null : number(part(name).num_user);
    const wan = part("wan");
    // A console without a gateway has no uptime or internet connection to report.
    const uptime = wan["gw_system-stats"]?.uptime;
    return [
      uptime == null ? null : { seconds: number(Number(uptime)) },
      wan.status === undefined || wan.status === "unknown"
        ? null
        : wan.status === "ok"
          ? "Up"
          : "Down",
      users("lan"),
      users("wlan"),
    ];
  },
});
