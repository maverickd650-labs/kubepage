import type { TileSpec } from "../../shared/crds.gen";
import type { Monitor } from "../../shared/page";
import { statusOf } from "./request";

/**
 * Asks for the address and says whether it answered with one of the codes that count as up.
 *
 * By default that includes a sign-in, and an answer that turns the check away: 400, such as from a port
 * that expects HTTPS, and 429, such as from SearXNG when it keeps bots out.
 */
export async function checkAddress(
  { url, upCodes = ["200-403", 429] }: NonNullable<TileSpec["monitor"]>,
  timeout = 10_000,
): Promise<Monitor> {
  const ranges = upCodes.map((code) => String(code).split("-").map(Number));
  const isUp = (status: number) =>
    ranges.some(
      ([first = 0, last = first]) => first <= status && status <= last,
    );
  let start = performance.now();
  try {
    let status = await statusOf(url, "HEAD", timeout);
    // Some apps don't know HEAD.
    if (!isUp(status)) {
      start = performance.now();
      status = await statusOf(url, "GET", timeout);
    }
    return {
      up: isUp(status),
      milliseconds: Math.round(performance.now() - start),
    };
  } catch {
    return { up: false };
  }
}
