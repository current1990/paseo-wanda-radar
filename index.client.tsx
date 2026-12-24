import type { PluginClientContext, PluginSidebarItemProps, PluginWorkspaceRowBadgeItemProps } from "@getpaseo/plugin/client";
import { useSyncExternalStore } from "react";
import { watch, type Snapshot } from "./shared/radar";
import { AssistantSettings } from "./client/settings";
import { Header, RadarView, WorkspaceBadge } from "./client/radar";

export default function contribute(client: PluginClientContext) {
  // One stream per installation, shared even when many workspace rows are mounted.
  let data: Snapshot | undefined;
  const listeners = new Set<() => void>();
  function update(next: Snapshot) {
    if (data && next.synced && data.synced > next.synced) return;
    data = next;
    listeners.forEach(notify => notify());
  }
  function listen(notify: () => void) {
    listeners.add(notify);
    return () => { listeners.delete(notify); };
  }
  const useData = () => useSyncExternalStore(listen, () => data);
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  function offline() {
    if (stopped || retry) return;
    update({ items: [], synced: 0, daemonDate: "", notices: ["Wanda 暂不可用"], unavailable: ["Wanda"] });
    retry = setTimeout(() => { retry = undefined; stream = connect(); }, 10_000);
  }
  function connect() {
    const handle = client.subscribe(watch, {}, update, { onClosed: offline });
    void handle.ready.catch(offline);
    return handle;
  }
  let stream = connect();
  const settings = client.addSettingsScreen({
    id: "assistant", title: "主助理", icon: "Radar", Component: AssistantSettings,
  });
  const screen = client.addScreen({
    id: "overview", title: "任务雷达 · 全景",
    Component: props => <RadarView {...props} full useData={useData} update={update} />,
  });
  const header = client.addSidebarHeaderItem({
    id: "radar", title: "任务雷达",
    Component: (props: PluginSidebarItemProps) => <Header {...props} useData={useData} update={update} />,
  });
  const badges = client.addWorkspaceRowBadgeItem({
    id: "status", title: "任务雷达", icon: "Radar",
    Component: ({ workspaceId, host }: PluginWorkspaceRowBadgeItemProps) => {
      const rows = useData()?.items.filter(i => i.workspaceId === workspaceId);
      return rows?.length ? <WorkspaceBadge items={rows} hostId={host.id} /> : null;
    },
  });
  return () => { stopped = true; clearTimeout(retry); stream(); header(); badges(); screen(); settings(); };
}
