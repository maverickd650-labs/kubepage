// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import { Type } from "typebox";
import { url } from "../../../crds/fields";
import { at, defineApp } from "./app";

export const alertmanager = defineApp({
  options: Type.Object(
    { url },
    {
      description:
        "Alerts that are firing, how many of those are critical or a warning, and alerts that are silenced. Leaves out inhibited alerts and those with the severity none, such as the Watchdog of kube-prometheus-stack.",
    },
  ),
  labels: ["Firing", "Critical", "Warning", "Silenced"],
  async read({ url }, _, request) {
    const filter = encodeURIComponent('severity!="none"');
    const alerts: any[] = await request(
      at(url, `/api/v2/alerts?inhibited=false&filter=${filter}`),
    );
    const firing = alerts.filter(
      ({ status }) => status.silencedBy.length === 0,
    );
    const count = (severity: string) =>
      firing.filter(({ labels }) => labels.severity === severity).length;
    return [
      firing.length,
      count("critical"),
      count("warning"),
      alerts.length - firing.length,
    ];
  },
});
