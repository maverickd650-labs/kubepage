import { describe, expect, it } from "vitest";
import { formatClock } from "../src/web/components/clock";
import { resolveIcon } from "../src/web/components/icon";
import { searchAddress } from "../src/web/components/search";

describe("resolveIcon", () => {
  it.each([
    ["mdi-home", "https://cdn.jsdelivr.net/npm/@mdi/svg@7/svg/home.svg", true],
    ["plex.svg", "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/plex.svg", false],
    ["plex", "https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/plex.png", false],
    ["https://example.com/a.png", "https://example.com/a.png", false],
    ['mdi-x"); background: url("//evil', "https://cdn.jsdelivr.net/npm/@mdi/svg@7/svg/x%22)%3B%20background%3A%20url(%22%2F%2Fevil.svg", true],
  ])("%s", (icon, url, tinted) => {
    expect(resolveIcon(icon)).toEqual({ url, tinted });
  });
});

describe("searchAddress", () => {
  it("escapes the words", () => {
    expect(searchAddress("a & b", {})).toBe("https://duckduckgo.com/?q=a%20%26%20b");
  });
  it("uses the custom address", () => {
    expect(searchAddress("x", { provider: "custom", url: "https://s.example.com/?q=" })).toBe("https://s.example.com/?q=x");
  });
});

describe("formatClock", () => {
  const time = new Date(2026, 11, 27, 9, 5);
  it("follows the locale", () => {
    expect(formatClock(time, { locale: "en-GB" })).toBe("27 December 2026 at 09:05");
  });
  it("falls back to the browser's language when the tag is not valid", () => {
    expect(formatClock(time, { locale: "en-1" })).toBe(formatClock(time, {}));
  });
  it("can leave out either part", () => {
    expect(formatClock(time, { locale: "en-GB", dateStyle: "none" })).toBe("09:05");
    expect(formatClock(time, { dateStyle: "none", timeStyle: "none" })).toBe("");
  });
});
