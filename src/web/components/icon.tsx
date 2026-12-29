import { createMemo, createSignal, Match, Switch } from "solid-js";

const cdn = "https://cdn.jsdelivr.net";

interface ResolvedIcon {
  url: string;
  /** The icon is a single shape, to be filled with a colour or with the page's own. */
  shape: boolean;
  color?: string;
}

/** Turns an icon as written in a resource into an address. */
export function resolveIcon(icon: string): ResolvedIcon {
  if (/^https?:\/\//.test(icon)) return { url: icon, shape: false };

  const [, set, shape = "", color] =
    /^(mdi|si)-(.*?)(?:-(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}))?$/.exec(icon) ?? [];
  if (set) {
    const path = set === "mdi" ? "@mdi/svg@7/svg" : "simple-icons@16/icons";
    return {
      url: `${cdn}/npm/${path}/${encodeURIComponent(shape)}.svg`,
      shape: true,
      color,
    };
  }

  const selfhst = icon.startsWith("sh-");
  const file = selfhst ? icon.slice(3) : icon;
  const [, name = file, format = "png"] =
    /^(.*)\.(png|svg|webp)$/.exec(file) ?? [];
  const repository = selfhst ? "selfhst/icons" : "homarr-labs/dashboard-icons";
  return {
    url: `${cdn}/gh/${repository}/${format}/${encodeURIComponent(name)}.${format}`,
    shape: false,
  };
}

const mask = (url: string) => `url("${url}") center / contain no-repeat`;
const box = (size: number) => ({ width: `${size}px`, height: `${size}px` });

/** A Material Design icon in the colour of the text. */
export function Glyph(props: { icon: string; size: number }) {
  return (
    <span
      aria-hidden="true"
      class="block shrink-0 bg-current"
      style={{ ...box(props.size), mask: mask(resolveIcon(props.icon).url) }}
    />
  );
}

export function Icon(props: { icon: string; size: number }) {
  const icon = createMemo(() => resolveIcon(props.icon));
  const [failed, setFailed] = createSignal<string>();
  return (
    <Switch
      fallback={
        <img
          src={icon().url}
          alt=""
          // Not before its tab is chosen.
          loading="lazy"
          class="shrink-0 object-contain"
          style={box(props.size)}
          onError={() => setFailed(icon().url)}
        />
      }
    >
      <Match when={icon().shape}>
        <span
          aria-hidden="true"
          class={[
            "block shrink-0",
            { "bg-linear-to-b from-page-400 to-page-700": !icon().color },
          ]}
          style={{
            ...box(props.size),
            "background-color": icon().color,
            mask: mask(icon().url),
          }}
        />
      </Match>
      <Match when={failed() === icon().url}>
        <span class="block shrink-0" style={box(props.size)} />
      </Match>
    </Switch>
  );
}
