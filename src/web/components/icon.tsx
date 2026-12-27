import { useState } from "react";

const cdn = "https://cdn.jsdelivr.net";

/** Turns an icon as written in a resource into an address, and says whether to tint it. */
export function resolveIcon(icon: string): { url: string; tinted: boolean } {
  if (/^https?:\/\//.test(icon)) return { url: icon, tinted: false };
  if (icon.startsWith("mdi-")) {
    return { url: `${cdn}/npm/@mdi/svg@7/svg/${encodeURIComponent(icon.slice(4))}.svg`, tinted: true };
  }
  const [, name = icon, extension = "png"] = /^(.*)\.(png|svg|webp)$/.exec(icon) ?? [];
  return {
    url: `${cdn}/gh/homarr-labs/dashboard-icons/${extension}/${encodeURIComponent(name)}.${extension}`,
    tinted: false,
  };
}

/** A Material Design icon in the colour of the text. */
export function Glyph({ icon, size }: { icon: string; size: number }) {
  return (
    <span
      aria-hidden
      className="block shrink-0 bg-current"
      style={{ width: size, height: size, mask: `url("${resolveIcon(icon).url}") center / contain no-repeat` }}
    />
  );
}

export function Icon({ icon, size }: { icon: string; size: number }) {
  const { url, tinted } = resolveIcon(icon);
  const [failed, setFailed] = useState<string>();
  const box = { width: size, height: size };
  if (tinted) {
    return (
      <span
        aria-hidden
        className="block shrink-0 bg-linear-to-b from-page-400 to-page-700"
        style={{ ...box, mask: `url("${url}") center / contain no-repeat` }}
      />
    );
  }
  if (failed === url) return <span className="block shrink-0" style={box} />;
  return (
    <img
      src={url}
      alt=""
      className="shrink-0 object-contain"
      style={box}
      onError={() => setFailed(url)}
    />
  );
}
