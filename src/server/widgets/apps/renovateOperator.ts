// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import { Type } from "typebox";
import { url } from "../../../crds/fields";
import { at, defineApp, sum } from "./app";

export const renovateOperator = defineApp({
  options: Type.Object(
    { url },
    {
      description:
        "Repositories, open pull requests, updates that wait for approval and failed runs of the Renovate Operator by mogenius. If it has a login, it has to allow anonymous reading.",
    },
  ),
  labels: ["Repositories", "Open PRs", "To approve", "Failed"],
  async read({ url }, _, request) {
    const jobs = await request(at(url, "/api/v1/renovatejobs"));
    const projects = jobs.flatMap(({ projects }: any) => projects);
    // Left out for a repository whose last run said nothing about pull requests.
    const activity = projects.flatMap(({ prActivity }: any) =>
      prActivity ? [prActivity] : [],
    );
    const count = (values: unknown[]) =>
      activity.length === 0 ? null : sum(values);
    return [
      projects.length,
      count(
        activity.flatMap(({ created, updated, unchanged }: any) => [
          created,
          updated,
          unchanged,
        ]),
      ),
      count(activity.map(({ needsApproval }: any) => needsApproval)),
      projects.filter(({ status }: any) => status === "failed").length,
    ];
  },
});
