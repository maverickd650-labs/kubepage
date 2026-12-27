import http from "node:http";
import https from "node:https";

const maxSize = 10 * 1024 * 1024;

/** A failure whose message is safe to show on the page: it never holds a key or what the app answered. */
export class WidgetError extends Error {}

export interface RequestOptions {
  headers?: Record<string, string>;
  /** Sent as JSON with POST. */
  body?: unknown;
  insecureSkipVerify?: boolean;
}

/** Fetches JSON from an app. The answer is `any`: a field that is not there counts as an unexpected answer. */
export type Request = (url: string, options?: RequestOptions) => Promise<any>;

/** Requests that share one deadline. */
export function requestWithin(timeout: number): Request {
  const signal = AbortSignal.timeout(timeout);
  return async (url, options = {}) => {
    try {
      return JSON.parse(await send(url, options, signal));
    } catch (error) {
      if (signal.aborted) throw new WidgetError(`No answer within ${timeout / 1000} seconds`, { cause: error });
      throw error;
    }
  };
}

// Not fetch(), which can't accept a self-signed certificate and would follow redirects with the key attached.
function send(url: string, { headers, body, insecureSkipVerify }: RequestOptions, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const secure = url.startsWith("https:");
    const request = (secure ? https : http).request(
      url,
      {
        method: payload ? "POST" : "GET",
        headers: {
          Accept: "application/json",
          ...(payload && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }),
          ...headers,
        },
        signal,
        ...(secure && { rejectUnauthorized: !insecureSkipVerify }),
      },
      (response) => {
        const problem = statusProblem(response.statusCode ?? 0);
        if (problem) {
          response.destroy();
          reject(new WidgetError(problem));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size > maxSize) {
            reject(new WidgetError("The answer is too large"));
            response.destroy();
          }
        });
        response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        response.on("error", reject);
      },
    );
    request.on("error", (error) => reject(new WidgetError(connectionProblem(error), { cause: error })));
    request.end(payload);
  });
}

function statusProblem(status: number): string | undefined {
  if (status >= 200 && status < 300) return undefined;
  if (status >= 300 && status < 400) return "Redirected elsewhere, check the url";
  if (status === 401 || status === 403) return "The key or password was refused";
  return `HTTP ${status}`;
}

/** Asks for an address without reading the answer, and accepts any certificate because nothing secret is sent. */
export function statusOf(url: string, method: "HEAD" | "GET", timeout: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const secure = url.startsWith("https:");
    const request = (secure ? https : http).request(
      url,
      { method, signal: AbortSignal.timeout(timeout), ...(secure && { rejectUnauthorized: false }) },
      (response) => {
        resolve(response.statusCode ?? 0);
        response.destroy();
      },
    );
    request.on("error", reject);
    request.end();
  });
}

export function connectionProblem(error: Error & { code?: string }): string {
  if (/CERT|SELF_SIGNED|UNABLE_TO|ERR_TLS/.test(error.code ?? "")) return "The TLS certificate is not trusted";
  return "Can't connect";
}
