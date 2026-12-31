import { useEffect, useState } from "react";
import type { HeaderWidget } from "../../shared/page";

type Options = NonNullable<HeaderWidget["datetime"]>;

export function formatClock(
  now: Date,
  { dateStyle = "long", timeStyle = "short", locale, hour12 }: Options,
): string {
  if (dateStyle === "none" && timeStyle === "none") return "";
  const styles = {
    dateStyle: dateStyle === "none" ? undefined : dateStyle,
    timeStyle: timeStyle === "none" ? undefined : timeStyle,
    hour12,
  };
  try {
    return new Intl.DateTimeFormat(locale, styles).format(now);
  } catch {
    // The CRD's pattern lets through some tags that browsers refuse, such as en-1.
    return new Intl.DateTimeFormat(undefined, styles).format(now);
  }
}

export function Clock(options: Options) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time className="block text-sm text-balance sm:text-xl sm:whitespace-nowrap tabular-nums text-page-800 dark:text-page-200">
      {formatClock(now, options)}
    </time>
  );
}
