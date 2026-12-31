import { useEffect, useState } from "react";

/** The chosen tab lives in the address, so it survives a reload and can be linked to. */
export function useTab(tabs: string[]): string | undefined {
  const [hash, setHash] = useState(readHash);
  useEffect(() => {
    const update = () => setHash(readHash());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return (
    tabs.find((tab) => tab === hash) ??
    tabs.find((tab) => tab.toLowerCase() === hash.toLowerCase()) ??
    tabs[0]
  );
}

function readHash(): string {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return "";
  }
}

export function Tabs({
  tabs,
  current,
}: {
  tabs: string[];
  current: string | undefined;
}) {
  return (
    <nav aria-label="Tabs" className="card my-4 flex p-1 sm:gap-2">
      {tabs.map((tab) => (
        <a
          key={tab}
          href={`#${encodeURIComponent(tab)}`}
          aria-current={tab === current ? "page" : undefined}
          className="h-8 min-w-0 flex-1 truncate rounded-md px-2 text-center leading-8 text-page-800 hover:bg-page-300/20 aria-[current]:bg-page-300/40 dark:text-page-200 dark:hover:bg-white/10 dark:aria-[current]:bg-white/10"
        >
          {tab}
        </a>
      ))}
    </nav>
  );
}
