import { Type } from "typebox";
import { credentialsSecretRef, url } from "../../../crds/fields";
import { at, defineApp, number } from "./app";

export const grafana = defineApp({
  options: Type.Object(
    {
      url,
      credentialsSecretRef: credentialsSecretRef(
        "The Secret that holds the username and password of a Grafana server admin. Grafana gives these numbers to nobody else. kubepage must be allowed to read it.",
      ),
      alertmanager: Type.Optional(
        Type.String({
          description:
            "Uid of an Alertmanager data source in Grafana to count firing alerts from. Leave out to count the alerts of Grafana itself.",
          pattern: "^[a-zA-Z0-9_-]{1,40}$",
        }),
      ),
    },
    { description: "Dashboards, data sources and alerts." },
  ),
  labels: ["Dashboards", "Data sources", "Alert rules", "Firing"],
  async read(
    { url, alertmanager = "grafana" },
    { username, password },
    request,
  ) {
    const credentials = Buffer.from(`${username}:${password}`).toString(
      "base64",
    );
    const headers = { Authorization: `Basic ${credentials}` };
    const firing = "active=true&silenced=false&inhibited=false";
    const [stats, alerts] = await Promise.all([
      request(at(url, "/api/admin/stats"), { headers }),
      request(
        at(url, `/api/alertmanager/${alertmanager}/api/v2/alerts?${firing}`),
        { headers },
      ),
    ]);
    return [
      stats.dashboards,
      stats.datasources,
      stats.alerts,
      alerts.length,
    ].map(number);
  },
});
