import { describe, expect, it } from "vitest";
import { buildPage } from "../src/server/build-page";
import {
  clusterUsage,
  longhornDisks,
  readWeather,
} from "../src/server/widgets/header";
import { quantity } from "../src/server/widgets/quantity";
import { formatMemory } from "../src/web/components/usage";
import { describeWeather } from "../src/web/components/weather";

const Gi = 2 ** 30;

describe("quantity", () => {
  it.each([
    ["1200m", 1.2],
    ["123456789n", 0.123456789],
    ["500u", 0.0005],
    ["8", 8],
    ["32823712Ki", 32823712 * 1024],
    ["1.5Gi", 1.5 * Gi],
    ["2G", 2e9],
    ["1e3", 1000],
    ["3E", 3e18],
    [undefined, 0],
  ])("%s", (text, value) => {
    expect(quantity(text)).toBeCloseTo(value, 9);
  });
  it.each(["", "Gi", "1Xi"])("refuses %j", (text) => {
    expect(() => quantity(text)).toThrow("not a quantity");
  });
});

describe("clusterUsage", () => {
  const node = (name: string) => ({
    metadata: { name },
    status: { capacity: { cpu: "8", memory: "32Gi" } },
  });
  const metrics = (name: string, cpu: string, memory: string) => ({
    metadata: { name },
    usage: { cpu, memory },
  });

  it("adds up the nodes, and lists them only when asked", () => {
    const nodes = [node("node-10"), node("node-2")];
    const measured = [
      metrics("node-2", "500m", "4Gi"),
      metrics("node-10", "1500m", "8Gi"),
    ];
    const whole = {
      name: "home",
      used: { cpu: 2, memory: 12 * Gi },
      total: { cpu: 16, memory: 64 * Gi },
    };
    expect(clusterUsage(nodes, measured, "home")).toEqual([whole]);
    expect(
      clusterUsage(nodes, measured, "home", true).map(({ name }) => name),
    ).toEqual(["home", "node-2", "node-10"]);
  });

  it("leaves a node without measurements out of the total but still lists it", () => {
    const usage = clusterUsage(
      [node("a"), node("b")],
      [metrics("a", "4", "16Gi")],
      "home",
      true,
    );
    expect(usage[0]?.total).toEqual({ cpu: 8, memory: 32 * Gi });
    expect(usage[2]).toMatchObject({ name: "b", used: null });
  });
});

it("longhornDisks adds up the disks of each node, and a node may have none", () => {
  const disk = (storageAvailable: number, storageMaximum: number) => ({
    storageAvailable,
    storageMaximum,
  });
  const nodes = [
    {
      metadata: { name: "a" },
      status: { diskStatus: { one: disk(1, 10), two: disk(2, 20) } },
    },
    { metadata: { name: "b" }, status: {} },
  ];
  expect(longhornDisks(nodes, true)).toEqual([
    { name: "longhorn", free: 3, total: 30 },
    { name: "a", free: 3, total: 30 },
    { name: "b", free: 0, total: 0 },
  ]);
});

describe("weather", () => {
  it("asks Open-Meteo for the chosen place and units", async () => {
    let asked = "";
    const answer = {
      current: {
        time: "2026-12-27T11:00",
        interval: 900,
        temperature_2m: 45.3,
        weather_code: 61,
        is_day: 0,
      },
    };
    const values = await readWeather(
      { latitude: -33.9, longitude: 18.4, units: "imperial" },
      async (url) => {
        asked = url;
        return answer;
      },
    );
    expect(values).toEqual({
      weather: { temperature: 45.3, code: 61, day: false },
    });
    expect(Object.fromEntries(new URL(asked).searchParams)).toMatchObject({
      latitude: "-33.9",
      longitude: "18.4",
      temperature_unit: "fahrenheit",
    });
  });

  it("keeps the coordinates from the browser", () => {
    const weather = { latitude: -33.9, longitude: 18.4, label: "Town" };
    const page = buildPage(
      {
        metadata: { name: "home" },
        spec: { header: [{ weather }, { search: {} }] },
      },
      [],
    );
    expect(page.header).toEqual([
      { weather: { label: "Town" } },
      { search: { suggestions: false } },
    ]);
  });
  it("keeps the address of the suggestions from the browser", () => {
    const search = {
      suggestionsUrl: "http://search.internal/?key=secret&q=",
      newTab: true,
    };
    const page = buildPage(
      { metadata: { name: "home" }, spec: { header: [{ search }] } },
      [],
    );
    expect(page.header).toEqual([
      { search: { suggestions: true, newTab: true } },
    ]);
  });

  it("has words for a code it does not know", () => {
    expect(describeWeather(61, true)).toEqual([
      "Light rain",
      "mdi-weather-rainy",
    ]);
    expect(describeWeather(0, false)).toEqual(["Clear", "mdi-weather-night"]);
    expect(describeWeather(42, true)[0]).toBe("Unknown weather");
  });
});

it("formatMemory is precise only for small amounts", () => {
  expect(formatMemory(52.4 * Gi, "en-GB")).toBe("52 GiB");
  expect(formatMemory(1.52 * Gi, "en-GB")).toBe("1.5 GiB");
});
