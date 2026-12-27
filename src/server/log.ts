type Level = "info" | "warn" | "error";

/** One JSON object per line on stdout. */
export function log(
  level: Level,
  message: string,
  fields: Record<string, unknown> = {},
): void {
  console.log(
    JSON.stringify({
      time: new Date().toISOString(),
      level,
      message,
      ...fields,
    }),
  );
}
