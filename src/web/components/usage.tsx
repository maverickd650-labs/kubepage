import type { Disk, Usage } from "../../shared/page";
import { Glyph } from "./icon";
import { formatValue } from "./widget";

/** CPU above memory, for the cluster or for one node. */
export function UsageBlock({
  name,
  used,
  total,
  icon,
}: Usage & { icon: string }) {
  const memory =
    used && `${formatMemory(used.memory)} of ${formatMemory(total.memory)}`;
  return (
    <Block icon={icon} name={name}>
      <Line
        icon="mdi-memory"
        label="CPU"
        title={`CPU of ${name}`}
        text={used ? formatPercent(used.cpu, total.cpu) : "-"}
      />
      <Bar part={used?.cpu ?? 0} total={total.cpu} />
      <Line
        icon="mdi-chip"
        label="Free memory"
        title={
          memory ? `Memory of ${name}: ${memory} used` : `Memory of ${name}`
        }
        // What is free, as in Homepage.
        text={used ? formatMemory(total.memory - used.memory) : "-"}
        touchText={
          used
            ? `${formatGibibytes(total.memory - used.memory)} of ${formatMemory(total.memory)} free`
            : undefined
        }
      />
      <Bar part={used?.memory ?? 0} total={total.memory} />
    </Block>
  );
}

export function DiskBlock({ name, free, total }: Disk) {
  return (
    <Block icon="mdi-harddisk" name={name}>
      <Pair value={formatValue({ bytes: free })} label="Free" />
      <Pair value={formatValue({ bytes: total })} label="Total" />
      <Bar part={total - free} total={total} />
    </Block>
  );
}

function Block({
  icon,
  name,
  children,
}: {
  icon: string;
  name: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <Glyph icon={icon} size={20} />
      <div className="min-w-[85px] text-xs">
        {children}
        <div className="max-w-32 truncate pt-1 text-center">{name}</div>
      </div>
    </div>
  );
}

function Line({
  icon,
  label,
  title,
  text,
  touchText,
}: {
  icon: string;
  label: string;
  title: string;
  text: string;
  /** Takes the place of the text on screens that can't hover, to say what is in the title. */
  touchText?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2" title={title}>
      <span className="pl-0.5">
        <span className="sr-only">{label}: </span>
        <span className={touchText && "touch:hidden"}>{text}</span>
        {touchText && <span className="hidden touch:inline">{touchText}</span>}
      </span>
      <Glyph icon={icon} size={12} />
    </div>
  );
}

function Pair({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex justify-between gap-3 pr-1 pl-0.5">
      <span>{value}</span>
      <span>{label}</span>
    </div>
  );
}

function Bar({ part, total }: { part: number; total: number }) {
  const width =
    total > 0 ? Math.min(100, Math.max(0, (part / total) * 100)) : 0;
  return (
    <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-page-800/30 dark:bg-page-200/20">
      <div
        className="h-full rounded-full bg-page-800/70 dark:bg-page-200/50"
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

function formatPercent(part: number, total: number): string {
  return new Intl.NumberFormat(undefined, { style: "percent" }).format(
    total > 0 ? part / total : 0,
  );
}

/** In GiB, because that is how memory is sized and how Kubernetes writes it. */
export function formatMemory(bytes: number, locale?: string): string {
  return `${formatGibibytes(bytes, locale)} GiB`;
}

function formatGibibytes(bytes: number, locale?: string): string {
  const gibibytes = bytes / 2 ** 30;
  const maximumFractionDigits = gibibytes < 10 ? 1 : 0;
  return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(
    gibibytes,
  );
}
