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

type Ask = (method: string, params?: unknown[]) => Promise<Answer>;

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
    const stop = () => {
      clearTimeout(timer);
      socket.terminate();
    };
    const fail = (error: unknown) => {
      stop();
      reject(error);
    };
    const timer = setTimeout(
      () => fail(new WidgetError(`No answer within ${timeout / 1000} seconds`)),
      timeout,
    );

    const ask = requestsOver(socket, fail);
    const read = async () => {
      await signIn(ask, key, username);
      return Promise.all(
        methods.map(async (method) => resultOf(await ask(method))),
      );
    };

    socket.on("error", (cause) =>
      fail(new WidgetError(connectionProblem(cause), { cause })),
    );
    socket.on("close", () =>
      fail(new WidgetError("The connection was closed")),
    );
    socket.on("open", () =>
      read().then((results) => {
        stop();
        resolve(results);
      }, fail),
    );
  });
}

/** Gives a function that sends a request and waits for its answer. `fail` hears of messages that can't be used. */
function requestsOver(socket: WebSocket, fail: (error: Error) => void): Ask {
  /** What to do with the answer to each request that has none yet, by its id. */
  const waiting = new Map<unknown, (answer: Answer) => void>();
  let requests = 0;
  let size = 0;

  socket.on("message", (data: Buffer) => {
    // maxPayload only limits each message.
    size += data.length;
    if (size > maxSize) {
      fail(new WidgetError("The answer is too large"));
      return;
    }
    let answer: Answer | null;
    try {
      answer = JSON.parse(String(data));
    } catch {
      fail(new Error("not JSON"));
      return;
    }
    // Events have no id, so nothing waits for them.
    const answered = waiting.get(answer?.id);
    if (!answer || typeof answered !== "function") return;
    waiting.delete(answer.id);
    answered(answer);
  });

  return (method, params = []) =>
    new Promise((answered) => {
      const id = requests++;
      waiting.set(id, answered);
      socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    });
}

async function signIn(
  ask: Ask,
  key: string,
  username: string | undefined,
): Promise<void> {
  // TrueNAS 28 drops the first way, which works without knowing whose key it is.
  const answer = await (username === undefined
    ? ask("auth.login_with_api_key", [key])
    : ask("auth.login_ex", [
        {
          mechanism: "API_KEY_PLAIN",
          username,
          api_key: key,
          login_options: { user_info: false },
        },
      ]));
  const problem = loginProblem(answer);
  if (problem) throw new WidgetError(problem);
}

function resultOf({ result, error }: Answer): unknown {
  // Usually a key whose user lacks the role. The message could quote the key, and errors are logged.
  if (error)
    throw new WidgetError("The key may not read this", {
      cause: new Error(`error code ${Number(error.code)}`),
    });
  return result;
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
