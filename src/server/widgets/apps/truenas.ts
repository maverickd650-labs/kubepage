// biome-ignore-all lint/suspicious/noExplicitAny: apps answer with any JSON, and a field that is not there counts as an error
import { Type } from "typebox";
import WebSocket from "ws";
import { apiKeySecretRef, flag, secureAddress } from "../../../crds/fields";
import { connectionProblem, maxSize, WidgetError } from "../request";
import { at, defineApp, number } from "./app";

export const truenas = defineApp({
  options: Type.Object(
    {
      url: secureAddress(
        "TrueNAS withdraws a key that is sent without encryption, so this has to be https.",
      ),
      apiKeySecretRef,
      insecureSkipVerify: Type.Optional(
        flag(
          "Accept any TLS certificate. TrueNAS comes with a self-signed one.",
        ),
      ),
    },
    { description: "Load, uptime and alerts, from TrueNAS 25.04 or later." },
  ),
  labels: ["Load", "Uptime", "Alerts"],
  async read({ url, insecureSkipVerify }, { key }) {
    const address = at(url, "/api/current").replace(/^http/, "ws");
    const [info, alerts] = (await callTrueNas(
      address,
      key,
      ["system.info", "alert.list"],
      insecureSkipVerify,
    )) as any[];
    return [
      { percent: (number(info.loadavg[0]) / number(info.cores)) * 100 },
      { seconds: number(info.uptime_seconds) },
      number(alerts.filter(({ dismissed }: any) => !dismissed).length),
    ];
  },
});

const timeout = 10_000;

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
  insecureSkipVerify = false,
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
    socket.on("open", () => send(0, "auth.login_with_api_key", [key]));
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
        if (answer.result !== true)
          finish(new WidgetError("The key or password was refused"));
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
