import { Type } from "typebox";
import { resourceName } from "../../../crds/fields";
import { defineApp, number } from "./app";

export const externalSecrets = defineApp({
  options: Type.Object(
    {
      clusterSecretStore: resourceName(
        "Only the ExternalSecrets that name this store in spec.secretStoreRef count.",
      ),
    },
    {
      description:
        "How many ExternalSecrets of a ClusterSecretStore there are, are synced and are failing, and the time since the last sync. kubepage must be allowed to list them.",
    },
  ),
  labels: ["Total", "Synced", "Failing", "Last sync"],
  listsExternalSecrets: true,
  async read({ clusterSecretStore }, _, __, listExternalSecrets) {
    const all = await listExternalSecrets(clusterSecretStore);
    const ready = (value: string) =>
      all.filter(({ status }) =>
        status?.conditions?.some(
          ({ type, status }) => type === "Ready" && status === value,
        ),
      ).length;
    const syncs = all.flatMap(({ status }) =>
      status?.refreshTime ? [Date.parse(status.refreshTime)] : [],
    );
    return [
      all.length,
      ready("True"),
      // One that has not been tried yet is neither.
      ready("False"),
      syncs.length === 0
        ? null
        : {
            seconds: number(
              Math.max(0, (Date.now() - Math.max(...syncs)) / 1000),
            ),
          },
    ];
  },
});
