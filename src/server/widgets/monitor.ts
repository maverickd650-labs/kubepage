import type { Monitor } from "../../shared/page";
import { statusOf } from "./request";

/**
 * Asks for the address and says whether something answered.
 *
 * An app that wants a sign-in is up, and so is one that turns the check away: with 400, such as a port
 * that expects HTTPS, or with 429, such as SearXNG when it keeps bots out. One that can't be reached,
 * has no such page or reports an error is down.
 */
export async function checkAddress(url: string, timeout = 10_000): Promise<Monitor> {
  let start = performance.now();
  try {
    let status = await statusOf(url, "HEAD", timeout);
    // Some apps don't know HEAD.
    if (!isUp(status)) {
      start = performance.now();
      status = await statusOf(url, "GET", timeout);
    }
    return { up: isUp(status), milliseconds: Math.round(performance.now() - start) };
  } catch {
    return { up: false };
  }
}

const isUp = (status: number) => status <= 403 || status === 429;
