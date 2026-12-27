import { useState } from "react";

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

/** A Material Design icon in the colour of the text. */
export function Glyph({ icon, size }: { icon: string; size: number }) {
  return (
    <span
      aria-hidden
      className="block shrink-0 bg-current"
      style={{
        width: size,
        height: size,
        mask: `url("${resolveIcon(icon).url}") center / contain no-repeat`,
      }}
    />
  );
}

export function Icon({ icon, size }: { icon: string; size: number }) {
  const { url, shape, color } = resolveIcon(icon);
  const [failed, setFailed] = useState<string>();
  const box = { width: size, height: size };
  if (shape) {
    return (
      <span
        aria-hidden
        className={`block shrink-0 ${color ? "" : "bg-linear-to-b from-page-400 to-page-700"}`}
        style={{
          ...box,
          backgroundColor: color,
          mask: `url("${url}") center / contain no-repeat`,
        }}
      />
    );
  }
  if (failed === url) return <span className="block shrink-0" style={box} />;
  return (
    <img
      src={url}
      alt=""
      // Not before its tab is chosen.
      loading="lazy"
      className="shrink-0 object-contain"
      style={box}
      onError={() => setFailed(url)}
    />
  );
}
