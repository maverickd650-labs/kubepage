// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import { Type } from "typebox";
import WebSocket from "ws";
import {
  apiKeySecretRef,
  flag,
  secureAddress,
  text,
} from "../../../crds/fields";
import { connectionProblem, maxSize, WidgetError } from "../request";
import { at, defineApp, number } from "./app";

export const truenas = defineApp({
  options: Type.Object(
    {
      url: secureAddress(
        "TrueNAS withdraws a key that is sent without encryption, so this has to be https.",
      ),
      apiKeySecretRef,
      username: Type.Optional(
        text(256, {
          description:
            "The TrueNAS user that the API key belongs to. TrueNAS 28 and later need it.",
        }),
      ),
      insecureSkipVerify: Type.Optional(
        flag(
          "Accept any TLS certificate. TrueNAS comes with a self-signed one.",
        ),
      ),
    },
    { description: "Load, uptime and alerts, from TrueNAS 25.04 or later." },
  ),
  labels: ["Load", "Uptime", "Alerts"],
  async read({ url, username, insecureSkipVerify }, { key }) {
    const address = at(url, "/api/current").replace(/^http/, "ws");
    const [info, alerts] = (await callTrueNas(
      address,
      key,
      ["system.info", "alert.list"],
      { username, insecureSkipVerify },
    )) as any[];
    return [
      { percent: (number(info.loadavg[0]) / number(info.cores)) * 100 },
      { seconds: number(info.uptime_seconds) },
      number(alerts.filter(({ dismissed }: any) => !dismissed).length),
    ];
  },
});

const timeout = 10_000;
/** From JSON-RPC. */
const methodNotFound = -32601;

interface Answer {
  id?: number;
  result?: unknown;
  error?: { code?: unknown };
}

/** Signs in to TrueNAS and calls some of its methods. It has only a WebSocket API for this. */
export function callTrueNas(
  url: string,
  key: string,
  methods: string[],
  {
    username,
    insecureSkipVerify = false,
  }: { username?: string; insecureSkipVerify?: boolean } = {},
): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, {
      rejectUnauthorized: !insecureSkipVerify,
      maxPayload: maxSize,
    });
    const results = new Map<number, unknown>();
    let size = 0;
    const send = (id: number, method: string, params: unknown[] = []) =>
      socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));

    const finish = (error?: Error) => {
      clearTimeout(timer);
      socket.terminate();
      if (error) reject(error);
      else resolve(methods.map((_, index) => results.get(index + 1)));
    };
    const timer = setTimeout(
      () =>
        finish(new WidgetError(`No answer within ${timeout / 1000} seconds`)),
      timeout,
    );

    socket.on("error", (cause) =>
      finish(new WidgetError(connectionProblem(cause), { cause })),
    );
    socket.on("close", () =>
      finish(new WidgetError("The connection was closed")),
    );
    socket.on("open", () => {
      // TrueNAS 28 drops the first way, which works without knowing whose key it is.
      if (username === undefined) send(0, "auth.login_with_api_key", [key]);
      else
        send(0, "auth.login_ex", [
          {
            mechanism: "API_KEY_PLAIN",
            username,
            api_key: key,
            login_options: { user_info: false },
          },
        ]);
    });
    socket.on("message", (data: Buffer) => {
      // maxPayload only limits each message.
      size += data.length;
      if (size > maxSize) {
        finish(new WidgetError("The answer is too large"));
        return;
      }
      let answer: Answer | null;
      try {
        answer = JSON.parse(String(data));
      } catch {
        finish(new Error("not JSON"));
        return;
      }
      const id = answer?.id;
      // Events have no id.
      if (!answer || id === undefined || (id !== 0 && !methods[id - 1])) return;
      if (id === 0) {
        const problem = loginProblem(answer);
        if (problem) finish(new WidgetError(problem));
        else
          for (const [index, method] of methods.entries())
            send(index + 1, method);
        return;
      }
      if (answer.error) {
        // Usually a key whose user lacks the role. The message could quote the key, and errors are logged.
        finish(
          new WidgetError("The key may not read this", {
            cause: new Error(`error code ${Number(answer.error.code)}`),
          }),
        );
        return;
      }
      results.set(id, answer.result);
      if (results.size === methods.length) finish();
    });
  });
}

function loginProblem({ result, error }: Answer): string | undefined {
  if (error?.code === methodNotFound)
    return "This TrueNAS version needs the username too";
  // Only the newer way to sign in gives more than true or false.
  const type = (result as { response_type?: unknown } | null | undefined)
    ?.response_type;
  if (result === true || type === "SUCCESS") return undefined;
  if (type === "EXPIRED") return "The key has expired";
  // From the standby half of a pair.
  if (type === "REDIRECT") return "Redirected elsewhere, check the url";
  return "The key or password was refused";
}
