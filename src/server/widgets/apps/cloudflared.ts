import { Type } from "typebox";
import { apiKeySecretRef } from "../../../crds/fields";
import { bearer, defineApp } from "./app";

const tunnelStatuses = new Map<unknown, string>([
  ["healthy", "Healthy"],
  ["degraded", "Degraded"],
  ["down", "Down"],
  ["inactive", "Inactive"],
]);

export const cloudflared = defineApp({
  options: Type.Object(
    {
      accountId: Type.String({ pattern: "^[0-9a-f]{32}$" }),
      tunnelId: Type.String({
        pattern: "^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$",
      }),
      apiKeySecretRef,
    },
    {
      description:
        "State of a Cloudflare Tunnel. The API token needs the Cloudflare Tunnel Read permission.",
    },
  ),
  labels: ["Status", "Connected for"],
  async read({ accountId, tunnelId }, { key }, request) {
    const { result } = await request(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/cfd_tunnel/${tunnelId}`,
      bearer(key),
    );
    const status = tunnelStatuses.get(result.status);
    // Without the status itself, because errors are logged.
    if (!status) throw new Error("unknown status");
    const connected = Date.parse(result.conns_active_at ?? "");
    return [
      status,
      Number.isNaN(connected)
        ? null
        : { seconds: Math.max(0, (Date.now() - connected) / 1000) },
    ];
  },
});
