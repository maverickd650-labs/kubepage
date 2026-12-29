import { For, Show } from "solid-js";
import type { WidgetState, WidgetValue } from "../../shared/page";

/** The numbers of an app. Shows a dash for each until they arrive. */
export function Widget(props: {
  labels: string[];
  state: WidgetState | undefined;
}) {
  const error = () =>
    props.state && "error" in props.state ? props.state.error : undefined;
  const values = () =>
    props.state && "values" in props.state ? props.state.values : [];
  return (
    <Show
      when={error() === undefined}
      fallback={
        <div class="m-1 flex min-h-11 items-center justify-center rounded-sm bg-rose-900/80 p-1 text-center text-xs font-medium text-rose-50">
          {error()}
        </div>
      }
    >
      <dl class="flex flex-wrap">
        <For each={props.labels}>
          {(label, index) => (
            <div class="m-1 flex flex-1 flex-col-reverse justify-end rounded-sm bg-page-200/50 p-1 text-center dark:bg-page-900/20">
              <dt class="text-xs font-bold uppercase">{label}</dt>
              <dd class="text-sm font-thin">
                {formatValue(values()[index()] ?? null)}
              </dd>
            </div>
          )}
        </For>
      </dl>
    </Show>
  );
}

export function formatValue(value: WidgetValue, locale?: string): string {
  if (value === null) return "-";
  if (typeof value === "string") return value;
  if (typeof value === "number")
    return new Intl.NumberFormat(locale).format(value);
  if ("bytes" in value) return formatBytes(value.bytes, locale);
  if ("seconds" in value) return formatDuration(value.seconds, locale);
  return new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(value.percent / 100);
}

const byteUnits = [
  "byte",
  "kilobyte",
  "megabyte",
  "gigabyte",
  "terabyte",
  "petabyte",
];

function formatBytes(bytes: number, locale?: string): string {
  // Rounding up to 1,000 of one unit should read as 1 of the next.
  const magnitude = Math.floor(
    Math.log10(Math.max(1, Math.abs(Number(bytes.toPrecision(3))))) / 3,
  );
  const power = Math.min(magnitude, byteUnits.length - 1);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: byteUnits[power],
    unitDisplay: power === 0 ? "long" : "short",
    maximumSignificantDigits: 3,
  }).format(bytes / 1000 ** power);
}

/** The two largest units, such as 12d 4h. */
function formatDuration(seconds: number, locale?: string): string {
  const minutes = Math.floor(seconds / 60);
  const parts: [number, string][] = [
    [Math.floor(minutes / 1440), "day"],
    [Math.floor(minutes / 60) % 24, "hour"],
    [minutes % 60, "minute"],
  ];
  const first = parts.findIndex(([amount]) => amount > 0);
  return (
    first === -1
      ? parts.slice(-1)
      : parts.slice(first, first + 2).filter(([amount]) => amount > 0)
  )
    .map(([amount, unit]) =>
      new Intl.NumberFormat(locale, {
        style: "unit",
        unit,
        unitDisplay: "narrow",
      }).format(amount),
    )
    .join(" ");
}
