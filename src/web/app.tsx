import { type ComponentType, lazy, Suspense, useEffect } from "react";
import type { Page, WidgetsMessage } from "../shared/page";
import { useAppearance } from "./appearance";
import { Bookmarks } from "./components/bookmarks";
import { Failure } from "./components/failure";
import { Groups } from "./components/groups";
import { Header } from "./components/header";
import { Stale, Waiting } from "./components/stale";
import { Tabs, useTab } from "./components/tabs";
import { usePage } from "./use-page";

// Apart from the rest, so that the page does not wait for it. Without it the page still works.
const QuickLaunch = lazy<ComponentType<{ page: Page }>>(() =>
  import("./components/quick-launch").catch(() => ({ default: () => null })),
);

export function App() {
  const { message, widgets, staleSince } = usePage();
  useAppearance(
    message?.page?.theme ?? "auto",
    message?.page?.color ?? "slate",
  );

  if (!message) return staleSince ? <Waiting /> : null;
  return (
    <>
      {message.page ? (
        <Failure data={message}>
          <PageView page={message.page} widgets={widgets} />
        </Failure>
      ) : (
        <NoDashboard {...message.dashboard} />
      )}
      <Stale since={staleSince} />
    </>
  );
}

function PageView({ page, widgets }: { page: Page; widgets: WidgetsMessage }) {
  const tabs = [...new Set(page.groups.flatMap(({ tab }) => tab ?? []))];
  const [tab, setTab] = useTab(tabs);

  useEffect(() => {
    document.title = page.title;
  }, [page.title]);

  return (
    <main
      className={`px-5 pt-9 pb-8 sm:px-9 sm:pt-[3.25rem] ${page.quickLaunch ? "touch:pb-20" : ""} ${page.fullWidth ? "" : "container mx-auto min-[112rem]:max-w-[112rem]"}`}
    >
      {page.background && <Background {...page.background} />}
      <h1 className="sr-only">{page.title}</h1>
      {page.header.length > 0 && (
        <Header
          widgets={page.header}
          states={widgets.header}
          style={page.headerStyle}
        />
      )}
      {tabs.length > 0 && <Tabs tabs={tabs} current={tab} onSelect={setTab} />}
      <Groups
        groups={page.groups}
        tab={tab}
        widgets={widgets}
        equalHeights={page.equalHeights}
      />
      {page.bookmarks.length > 0 && <Bookmarks groups={page.bookmarks} />}
      {page.quickLaunch && (
        <Suspense>
          <QuickLaunch page={page} />
        </Suspense>
      )}
    </main>
  );
}

function Background({ image, opacity }: NonNullable<Page["background"]>) {
  return (
    <div
      aria-hidden
      className="fixed inset-0 -z-10 bg-cover bg-center"
      style={{
        backgroundImage: `url(${JSON.stringify(image)})`,
        opacity: opacity / 100,
      }}
    />
  );
}

function NoDashboard({ namespace, name }: { namespace: string; name: string }) {
  return (
    <main className="mx-auto max-w-lg px-5 py-24">
      <div className="card p-6">
        <h1 className="mb-2 text-xl font-medium">No dashboard yet</h1>
        <p className="text-sm">
          Create a <code>Dashboard</code> named <code>{name}</code> in the{" "}
          <code>{namespace}</code> namespace. This page updates when it appears.
        </p>
      </div>
    </main>
  );
}
