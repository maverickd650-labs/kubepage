import type { FormEvent } from "react";
import type { HeaderWidget } from "../../shared/page";

type Options = NonNullable<HeaderWidget["search"]>;

const providers = {
  duckduckgo: "https://duckduckgo.com/?q=",
  google: "https://www.google.com/search?q=",
  bing: "https://www.bing.com/search?q=",
  brave: "https://search.brave.com/search?q=",
};

export function searchAddress(words: string, { provider = "duckduckgo", url }: Options): string {
  const prefix = provider === "custom" ? (url ?? "") : providers[provider];
  return prefix + encodeURIComponent(words);
}

export function Search(options: Options) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const words = String(new FormData(event.currentTarget).get("q")).trim();
    if (!words) return;
    const address = searchAddress(words, options);
    if (options.newTab) window.open(address, "_blank", "noopener");
    else window.location.assign(address);
  };
  return (
    <form
      role="search"
      onSubmit={submit}
      className="flex h-8 rounded-md border border-page-300 bg-white/50 focus-within:border-page-500 dark:border-page-200/50 dark:bg-white/10 dark:focus-within:border-page-200"
    >
      <input
        name="q"
        type="search"
        aria-label="Search the web"
        placeholder="Search..."
        autoComplete="off"
        className="min-w-0 grow px-3 text-xs text-page-900 outline-none placeholder:text-page-900 dark:text-white dark:placeholder:text-white/80"
      />
      <button
        type="submit"
        aria-label="Search"
        className="flex w-11 cursor-pointer items-center justify-center rounded-r-[5px] bg-page-600/40 text-white dark:bg-white/10"
      >
        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden>
          <circle cx="10" cy="10" r="7" />
          <path d="m15.5 15.5 6 6" />
        </svg>
      </button>
    </form>
  );
}
