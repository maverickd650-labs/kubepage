import type { KubeConfig } from "@kubernetes/client-node";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchResources } from "../src/server/resources";

const informer = vi.hoisted(() => {
  const listeners = new Map<string, (error: unknown) => void>();
  return {
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    list: () => [],
    on: (event: string, listener: (error: unknown) => void) =>
      void listeners.set(event, listener),
    fail: (error: unknown = new Error("connection lost")) =>
      listeners.get("error")?.(error),
  };
});
vi.mock("@kubernetes/client-node", () => ({ makeInformer: () => informer }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const kind = {
  plural: "tiles",
  apiPath: "/apis/x/v1",
  list: async () => ({ items: [] }),
};
const options = { namespace: undefined, onChange: () => {} };

it("waits longer after each failure, but starts over once a watch has worked for a while", async () => {
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  const watched = watchResources({} as KubeConfig, kind, options);
  const retriesWithin = async (time: number) => {
    const before = informer.start.mock.calls.length;
    informer.fail();
    await vi.advanceTimersByTimeAsync(time);
    return informer.start.mock.calls.length - before;
  };
  expect(await retriesWithin(1_000)).toBe(1);
  expect(await retriesWithin(1_000)).toBe(0);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(output).toHaveBeenCalledTimes(1);

  // The watch resumed without a new list, so nothing else says that it works again.
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  expect(await retriesWithin(1_000)).toBe(1);
  expect(output).toHaveBeenCalledTimes(2);
  watched.stop();
});

it("never waits longer than 30 seconds between retries", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const watched = watchResources({} as KubeConfig, kind, options);
  for (const seconds of [1, 2, 4, 8, 16, 30, 30]) {
    const before = informer.start.mock.calls.length;
    informer.fail();
    await vi.advanceTimersByTimeAsync(seconds * 1_000 - 1);
    expect(informer.start).toHaveBeenCalledTimes(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(informer.start).toHaveBeenCalledTimes(before + 1);
  }
  watched.stop();
});

it("tells a refusal from a failure that may pass, and says when that changes", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const onChange = vi.fn();
  const watched = watchResources({} as KubeConfig, kind, {
    ...options,
    onChange,
  });
  const answers = [
    { error: { code: 500 }, refused: false, changes: 1 },
    { error: { code: 404 }, refused: true, changes: 2 },
    { error: { code: 403 }, refused: true, changes: 2 },
    { error: new Error("connection lost"), refused: false, changes: 3 },
  ];
  for (const { error, refused, changes } of answers) {
    informer.fail(error);
    expect(watched.tried()).toBe(true);
    expect(watched.refused()).toBe(refused);
    expect(onChange).toHaveBeenCalledTimes(changes);
    await vi.advanceTimersByTimeAsync(30_000);
  }
  watched.stop();
});
