import { type ParentProps, Show } from "solid-js";
import type { Disk, Usage } from "../../shared/page";
import { Glyph } from "./icon";
import { formatValue } from "./widget";

/** CPU above memory, for the cluster or for one node. */
export function UsageBlock(props: Usage & { icon: string }) {
  // What is free, as in Homepage.
  const free = () => props.used && props.total.memory - props.used.memory;
  const memoryTitle = () => {
    const title = `Memory of ${props.name}`;
    return props.used
      ? `${title}: ${formatMemory(props.used.memory)} of ${formatMemory(props.total.memory)} used`
      : title;
  };
  return (
    <Block icon={props.icon} name={props.name}>
      <Line
        icon="mdi-memory"
        label="CPU"
        title={`CPU of ${props.name}`}
        text={props.used ? formatPercent(props.used.cpu, props.total.cpu) : "-"}
      />
      <Bar part={props.used?.cpu ?? 0} total={props.total.cpu} />
      <Line
        icon="mdi-chip"
        label="Free memory"
        title={memoryTitle()}
        text={formatFree(free())}
        touchText={touchFree(free(), props.total.memory)}
      />
      <Bar part={props.used?.memory ?? 0} total={props.total.memory} />
    </Block>
  );
}

const formatFree = (free: number | null) =>
  free === null ? "-" : formatMemory(free);
const touchFree = (free: number | null, total: number) =>
  free === null
    ? undefined
    : `${formatGibibytes(free)} of ${formatMemory(total)} free`;

export function DiskBlock(props: Disk) {
  return (
    <Block icon="mdi-harddisk" name={props.name}>
      <Pair value={formatValue({ bytes: props.free })} label="Free" />
      <Pair value={formatValue({ bytes: props.total })} label="Total" />
      <Bar part={props.total - props.free} total={props.total} />
    </Block>
  );
}

function Block(props: ParentProps<{ icon: string; name: string }>) {
  return (
    <div class="flex items-center gap-3 py-1.5">
      <Glyph icon={props.icon} size={20} />
      <div class="min-w-[85px] text-xs">
        {props.children}
        <div class="max-w-32 truncate pt-1 text-center">{props.name}</div>
      </div>
    </div>
  );
}

interface LineProps {
  icon: string;
  label: string;
  title: string;
  text: string;
  /** Takes the place of the text on screens that can't hover, to say what is in the title. */
  touchText?: string;
}

function Line(props: LineProps) {
  return (
    <div class="flex items-center justify-between gap-2" title={props.title}>
      <span class="pl-0.5">
        <span class="sr-only">{props.label}: </span>
        <span class={{ "touch:hidden": !!props.touchText }}>{props.text}</span>
        <Show when={props.touchText}>
          <span class="hidden touch:inline">{props.touchText}</span>
        </Show>
      </span>
      <Glyph icon={props.icon} size={12} />
    </div>
  );
}

function Pair(props: { value: string; label: string }) {
  return (
    <div class="flex justify-between gap-3 pr-1 pl-0.5">
      <span>{props.value}</span>
      <span>{props.label}</span>
    </div>
  );
}

function Bar(props: { part: number; total: number }) {
  const width = () =>
    props.total > 0
      ? Math.min(100, Math.max(0, (props.part / props.total) * 100))
      : 0;
  return (
    <div class="mt-0.5 h-1 overflow-hidden rounded-full bg-page-800/30 dark:bg-page-200/20">
      <div
        class="h-full rounded-full bg-page-800/70 dark:bg-page-200/50"
        style={{ width: `${width()}%` }}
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
