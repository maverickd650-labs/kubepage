import { useEffect } from "react";
import type { Page, WidgetsMessage } from "../shared/page";
import { useAppearance } from "./appearance";
import { Bookmarks } from "./components/bookmarks";
import { Groups } from "./components/groups";
import { Header } from "./components/header";
import { Tabs, useTab } from "./components/tabs";
import { usePage } from "./use-page";

export function App() {
  const { message, widgets } = usePage();
  useAppearance(message?.page?.theme ?? "auto", message?.page?.color ?? "slate");

  if (!message) return null;
  if (!message.page) return <NoDashboard {...message.dashboard} />;
  return <PageView page={message.page} widgets={widgets} />;
}

function PageView({ page, widgets }: { page: Page; widgets: WidgetsMessage }) {
  const tabs = [...new Set(page.groups.flatMap(({ tab }) => tab ?? []))];
  const [tab, setTab] = useTab(tabs);
  const groups = page.groups.filter((group) => !group.tab || group.tab === tab);

  useEffect(() => {
    document.title = page.title;
  }, [page.title]);

  return (
    <main className="px-5 pt-9 pb-8 sm:px-9 sm:pt-[3.25rem]">
      <h1 className="sr-only">{page.title}</h1>
      {page.header.length > 0 && <Header widgets={page.header} states={widgets.header} style={page.headerStyle} />}
      {tabs.length > 0 && <Tabs tabs={tabs} current={tab} onSelect={setTab} />}
      <Groups groups={groups} widgets={widgets.tiles} />
      {page.bookmarks.length > 0 && <Bookmarks groups={page.bookmarks} />}
    </main>
  );
}

function NoDashboard({ namespace, name }: { namespace: string; name: string }) {
  return (
    <main className="mx-auto max-w-lg px-5 py-24">
      <div className="card p-6">
        <h1 className="mb-2 text-xl font-medium">No dashboard yet</h1>
        <p className="text-sm">
          Create a <code>Dashboard</code> named <code>{name}</code> in the <code>{namespace}</code> namespace. This page
          updates when it appears.
        </p>
      </div>
    </main>
  );
}
