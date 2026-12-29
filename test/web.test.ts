import { describe, expect, it } from "vitest";
import { formatClock } from "../src/web/components/clock";
import { resolveIcon } from "../src/web/components/icon";
import { searchAddress } from "../src/web/components/search";
import { formatMemory } from "../src/web/components/usage";
import { describeWeather } from "../src/web/components/weather";
import { formatValue } from "../src/web/components/widget";
import { matchName } from "../src/web/match-name";

describe("resolveIcon", () => {
  it.each([
    ["mdi-home", "https://cdn.jsdelivr.net/npm/@mdi/svg@7/svg/home.svg", true],
    [
      "plex.svg",
      "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/plex.svg",
      false,
    ],
    [
      "plex",
      "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/plex.png",
      false,
    ],
    ["https://example.com/a.png", "https://example.com/a.png", false],
    [
      'mdi-x"); background: url("//evil',
      "https://cdn.jsdelivr.net/npm/@mdi/svg@7/svg/x%22)%3B%20background%3A%20url(%22%2F%2Fevil.svg",
      true,
    ],
    [
      "sh-plex",
      "https://cdn.jsdelivr.net/gh/selfhst/icons/png/plex.png",
      false,
    ],
    [
      "sh-plex.svg",
      "https://cdn.jsdelivr.net/gh/selfhst/icons/svg/plex.svg",
      false,
    ],
    [
      "si-plex",
      "https://cdn.jsdelivr.net/npm/simple-icons@16/icons/plex.svg",
      true,
    ],
  ])("%s", (icon, url, shape) => {
    expect(resolveIcon(icon)).toEqual({ url, shape });
  });
  it.each([
    ["si-plex-#e5a00d", "simple-icons@16/icons/plex.svg", "#e5a00d"],
    ["mdi-flask-outline-#fff", "@mdi/svg@7/svg/flask-outline.svg", "#fff"],
  ])("%s", (icon, path, color) => {
    expect(resolveIcon(icon)).toEqual({
      url: `https://cdn.jsdelivr.net/npm/${path}`,
      shape: true,
      color,
    });
  });
});

describe("searchAddress", () => {
  it("escapes the words", () => {
    expect(searchAddress("a & b", {})).toBe(
      "https://duckduckgo.com/?q=a%20%26%20b",
    );
  });
  it("uses the custom address", () => {
    expect(
      searchAddress("x", {
        provider: "custom",
        url: "https://s.example.com/?q=",
      }),
    ).toBe("https://s.example.com/?q=x");
  });
});

describe("formatClock", () => {
  const time = new Date(2026, 11, 27, 9, 5);
  it("follows the locale", () => {
    expect(formatClock(time, { locale: "en-GB" })).toBe(
      "27 December 2026 at 09:05",
    );
  });
  it("falls back to the browser's language when the tag is not valid", () => {
    expect(formatClock(time, { locale: "en-1" })).toBe(formatClock(time, {}));
  });
  it("can be told to use 12 hours", () => {
    expect(
      formatClock(time, { locale: "en-GB", dateStyle: "none", hour12: true }),
    ).toBe("09:05 am");
  });
  it("can leave out either part", () => {
    expect(formatClock(time, { locale: "en-GB", dateStyle: "none" })).toBe(
      "09:05",
    );
    expect(formatClock(time, { dateStyle: "none", timeStyle: "none" })).toBe(
      "",
    );
  });
});

describe("formatValue", () => {
  it.each([
    [null, "-"],
    ["Healthy", "Healthy"],
    [0, "0"],
    [15000, "15,000"],
    [{ bytes: 0 }, "0 bytes"],
    [{ bytes: 3e12 }, "3 TB"],
    [{ bytes: 1.2345e9 }, "1.23 GB"],
    [{ bytes: 999_999 }, "1 MB"],
    [{ percent: 7.5 }, "7.5%"],
    [{ percent: 12.34 }, "12.3%"],
    [{ seconds: 30 }, "0m"],
    [{ seconds: 7_260 }, "2h 1m"],
    [{ seconds: 1_036_800 }, "12d"],
    [{ seconds: 90_000 }, "1d 1h"],
  ])("%j", (value, text) => {
    expect(formatValue(value, "en-GB")).toBe(text);
  });
});

describe("matchName", () => {
  it("wants every letter, in order", () => {
    expect(matchName("Plex", "Plex")).toBe(1);
    expect(matchName("Plex", "plx")).toBeGreaterThan(0);
    expect(matchName("Plex", "pxl")).toBe(0);
    expect(matchName("Plex", "plexx")).toBe(0);
  });

  it.each([
    ["the whole name", "Plex", "Plexamp", "plex"],
    ["the start before a later word", "Home Assistant", "My Home", "home"],
    ["a later word before the middle", "Pocket ID", "Grid", "id"],
    ["a space before another sign", "Read news", "Read/news", "news"],
    ["a dash like a space", "Paperless-ngx", "Paperless/ngx", "ngx"],
    ["letters together before those apart", "Plex", "Paperless", "ple"],
    ["the first letters of words", "Home Assistant", "Chat", "ha"],
    ["fewer words skipped", "A b news", "A b c news", "anews"],
  ])("prefers %s", (_, better, worse, words) => {
    expect(matchName(better, words)).toBeGreaterThan(matchName(worse, words));
  });
});

it("describeWeather has words for a code it does not know", () => {
  expect(describeWeather(61, true)).toEqual([
    "Light rain",
    "mdi-weather-rainy",
  ]);
  expect(describeWeather(0, false)).toEqual(["Clear", "mdi-weather-night"]);
  expect(describeWeather(42, true)[0]).toBe("Unknown weather");
});

it("formatMemory is precise only for small amounts", () => {
  expect(formatMemory(52.4 * 2 ** 30, "en-GB")).toBe("52 GiB");
  expect(formatMemory(1.52 * 2 ** 30, "en-GB")).toBe("1.5 GiB");
});
