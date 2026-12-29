import { createMemo } from "solid-js";
import type { HeaderWidget, Weather as Values } from "../../shared/page";
import { Glyph } from "./icon";

export function Weather(props: NonNullable<HeaderWidget["weather"]> & Values) {
  const described = createMemo(() => describeWeather(props.code, props.day));
  const degrees = () =>
    new Intl.NumberFormat(undefined, {
      style: "unit",
      unit: props.units === "imperial" ? "fahrenheit" : "celsius",
      maximumFractionDigits: 1,
    }).format(props.temperature);
  return (
    // Open-Meteo's licence asks for a link to it.
    <a
      href="https://open-meteo.com/"
      title="Weather data by Open-Meteo.com"
      class="flex items-center gap-3"
    >
      <Glyph icon={described()[1]} size={40} />
      <span class="flex flex-col">
        <span class="text-sm">
          {props.label ? `${props.label}, ${degrees()}` : degrees()}
        </span>
        <span class="text-xs">{described()[0]}</span>
      </span>
    </a>
  );
}

/** What a WMO weather code means, and its icon. */
export function describeWeather(
  code: number,
  day: boolean,
): [text: string, icon: string] {
  const known: Record<number, [string, string]> = {
    0: day ? ["Sunny", "sunny"] : ["Clear", "night"],
    1: [
      day ? "Mainly sunny" : "Mainly clear",
      day ? "partly-cloudy" : "night-partly-cloudy",
    ],
    2: ["Partly cloudy", day ? "partly-cloudy" : "night-partly-cloudy"],
    3: ["Overcast", "cloudy"],
    45: ["Fog", "fog"],
    48: ["Freezing fog", "fog"],
    51: ["Light drizzle", "rainy"],
    53: ["Drizzle", "rainy"],
    55: ["Heavy drizzle", "rainy"],
    56: ["Light freezing drizzle", "snowy-rainy"],
    57: ["Freezing drizzle", "snowy-rainy"],
    61: ["Light rain", "rainy"],
    63: ["Rain", "rainy"],
    65: ["Heavy rain", "pouring"],
    66: ["Light freezing rain", "snowy-rainy"],
    67: ["Freezing rain", "snowy-rainy"],
    71: ["Light snow", "snowy"],
    73: ["Snow", "snowy"],
    75: ["Heavy snow", "snowy-heavy"],
    77: ["Snow grains", "snowy"],
    80: ["Light showers", "rainy"],
    81: ["Showers", "rainy"],
    82: ["Violent showers", "pouring"],
    85: ["Light snow showers", "snowy"],
    86: ["Snow showers", "snowy-heavy"],
    95: ["Thunderstorm", "lightning-rainy"],
    96: ["Thunderstorm with hail", "hail"],
    97: ["Heavy thunderstorm", "lightning-rainy"],
    99: ["Thunderstorm with heavy hail", "hail"],
  };
  const [text, icon] = known[code] ?? ["Unknown weather", "cloudy-alert"];
  return [text, `mdi-weather-${icon}`];
}
