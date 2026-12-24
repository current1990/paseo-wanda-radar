import { useMemo, useState, type ReactNode } from "react";
import { PanResponder, Platform, Pressable, Text, View, type ViewStyle } from "react-native";
import {
  openExternalUrl, useAgent, useAgents, useRpc, useSettings, useWorkspaces,
  type PluginPopoverProps, type PluginScreenProps, type PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { AgentChat, Icon, ScrollView, SidebarRow, WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { refresh, type Item, type Snapshot } from "../shared/radar";
import { chatWidth } from "./width";
import { assistantName, assistantQuery } from "./cc";
import { preferences, savePreference } from "./preferences";
import { badge, destination, displayTime, extraAttentionKind, project, sidebarState, type Row } from "./model";

type Store = { useData(): Snapshot | undefined; update(data: Snapshot): void };

function useRadar(hostId: string, data?: Snapshot) {
  const hosts = [hostId];
  const groups = useAgents({ hosts, groupBy: a => a.workspaceId });
  const agents = groups.flatMap(g => g.items.map(a => ({ id: a.id, workspaceId: g.key })));
  const bgWorkspaces = new Set(useWorkspaces({ hosts, where: w => w.background }).map(w => w.id));
  const waitingWorkspaces = new Set(useWorkspaces({ hosts, where: w => w.indicator === "waiting" }).map(w => w.id));
  const wsState = (id: string) => ({ background: bgWorkspaces.has(id), waiting: waitingWorkspaces.has(id) });
  const attention = useAgents({ hosts, where: a => !a.background && a.requiresAttention });
  const errors = useAgents({ hosts, where: a => a.requiresAttention && a.attentionReason === "error" });
  const extraCritical = useAgents({ hosts, where: a => extraAttentionKind(a, wsState(a.workspaceId)) === "critical" });
  const extraNormal = useAgents({ hosts, where: a => extraAttentionKind(a, wsState(a.workspaceId)) === "normal" });
  return project(data?.items ?? [], agents, attention, errors, [...extraCritical, ...extraNormal]);
}

export function WorkspaceBadge({ items, hostId }: { items: Item[]; hostId: string }) {
  const flagged = useAgents({ hosts: [hostId], where: a =>
    a.workspaceId === items[0].workspaceId && a.requiresAttention });
  const props = badge(items, flagged.map(a => ({ id: a.id, workspaceId: items[0].workspaceId })));
  return props && <WorkspaceRowBadge {...props} />;
}

export function Header({ theme, host, currentScreen, openPopover, useData, update }: PluginSidebarItemProps & Store) {
  const data = useData();
  const { urgent } = useRadar(host.id, data);
  const clocks = urgent.filter(i => i.due).length;
  const c = theme.colors;
  const size = theme.fontSize?.sm ?? 12;
  const row = sidebarState(currentScreen?.screenId, () => openPopover(props =>
    <RadarView {...props} useData={useData} update={update} />));
  return <SidebarRow icon="Radar" {...row}
    trailing={<View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <Text style={{ fontSize: size, color: urgent.length ? c.statusDanger : c.foregroundMuted,
        backgroundColor: c.surface2, fontWeight: "600", borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
        {urgent.length ? "● " + urgent.length : data?.unavailable.length ? "!" : data ? "0" : "…"}
      </Text>
      {clocks > 0 && <Text style={{ color: c.statusWarning, fontSize: size }}>⏰ {clocks}</Text>}
    </View>} />;
}

function useAssistant(hostId: string) {
  const hosts = [hostId];
  const settings = useSettings(preferences);
  const groups = useWorkspaces({ hosts, groupBy: w => ({ key: w.id,
    title: w.archivingAt || w.background ? undefined : w.title?.trim() || w.name }) });
  const names = new Map(groups.flatMap(g => g.title == null ? [] : [[g.key, g.title] as const]));
  const query = assistantQuery(names, settings.status === "ready" ? settings.values.assistantWorkspace : "");
  const [ref] = useAgents({ hosts, ...query });
  const agent = useAgent(ref ?? "", a => ({ id: a.id, title: a.title, workspaceId: a.workspaceId }));
  const selected = settings.status === "ready" && ref ? agent : null;
  return { agent: selected, name: assistantName(selected && names.get(selected.workspaceId)), workspaces: groups.flatMap(g => g.items) };
}

function AssistantChat({ assistant, theme }: {
  assistant: ReturnType<typeof useAssistant>; theme: PluginScreenProps["theme"];
}) {
  const { name, agent } = assistant;
  const label = { color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12, padding: 12 };
  if (!agent) return <Text style={label}>未找到主助理会话</Text>;
  if (typeof AgentChat !== "function") return <Text style={label}>当前客户端不支持内嵌对话</Text>;
  return <View style={{ flex: 1 }}>
    <Text numberOfLines={1} style={label}>{name} · {agent.title || "主会话"}</Text>
    <AgentChat key={agent.id} agentId={agent.id} />
  </View>;
}

// React Native Web supports the resize cursor beyond native ViewStyle's cursor union.
const gripStyle = Platform.OS === "web" ? { cursor: "col-resize" as ViewStyle["cursor"], userSelect: "none" } : null;

function ChatPane({ width, theme, children }: {
  width: number; theme: PluginScreenProps["theme"]; children: ReactNode;
}) {
  const settings = useSettings(preferences);
  const saved = settings.status === "ready" ? settings.values.chatWidth : undefined;
  const [preferred, setPreferred] = useState<number>();
  const [dragging, setDragging] = useState(false);
  const pan = useMemo(() => {
    let start = 0;
    let moved: number | undefined;
    function finish() {
      setDragging(false);
      if (moved !== undefined && moved !== start) void savePreference(settings, { chatWidth: moved });
    }
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant(event) {
        if (Platform.OS === "web") event.preventDefault();
        moved = undefined;
        start = chatWidth(width, saved);
        setDragging(true);
      },
      onPanResponderMove(_, { dx }) {
        moved = chatWidth(width, start, dx);
        setPreferred(moved);
      },
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
    });
  }, [width, saved, settings.status === "ready" && settings.revision]);
  return <>
    {width > 0 && <View {...pan.panHandlers} style={[gripStyle, { width: 8, marginLeft: 8, alignItems: "center" }]}>
      <View pointerEvents="none" style={{ flex: 1, width: 1,
        backgroundColor: dragging ? theme.colors.accent : theme.colors.border }} />
    </View>}
    <View style={width ? { width: chatWidth(width, preferred ?? saved) } : { flex: 1 }}>{children}</View>
  </>;
}

type RadarProps = Store & ((PluginPopoverProps & { full?: false }) | (PluginScreenProps & { full: true }));

export function RadarView(props: RadarProps) {
  const { host, layout, theme, openScreen, useData, update } = props;
  const full = props.full;
  const assistant = useAssistant(host.id);
  const [width, setWidth] = useState(0);
  const [chat, setChat] = useState<boolean>();
  const data = useData();
  const { urgent, running, far, done, extra, extraTarget } = useRadar(host.id, data);
  const workspaces = assistant.workspaces;
  const reload = useRpc(refresh);
  const [expanded, expand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const c = theme.colors;
  const small = { color: c.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 };
  const normal = { color: c.foreground, fontSize: theme.fontSize?.base ?? 14 };
  const pad = layout.compact ? 16 : 12;

  async function sync() {
    setBusy(true);
    setError("");
    try { update(await reload({})); }
    catch { setError("刷新失败，请稍后重试"); }
    finally { setBusy(false); }
  }

  async function openPath(path: string | null) {
    if (!path) return;
    try {
      await openExternalUrl("paseo://h/" + encodeURIComponent(host.id) + "/" + path);
      if (!props.full) props.close();
    } catch { setError("无法打开该会话或工作区"); }
  }

  function renderRow(row: Row, index: number) {
    const path = destination(row, workspaces);
    const marker = row.due ? "⏰ " : row.alert ? "⚡ " : "";
    const stamp = displayTime(row, data?.daemonDate);
    const time = stamp && !row.title.includes(stamp) ? stamp + " · " : "";
    return <Pressable key={index} disabled={!path} onPress={() => void openPath(path)} accessibilityRole={path ? "link" : "text"}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6,
        backgroundColor: pressed ? c.surface2 : c.surface1, padding: full ? 12 : 8,
        borderWidth: 1, borderColor: c.border, borderRadius: 8 })}>
      <View style={{ flex: 1, gap: full ? 5 : 2 }}>
        <Text numberOfLines={full ? 2 : 1} style={normal}>{marker}{time}{row.title}</Text>
        {!!row.summary && <Text numberOfLines={full ? 2 : 1} style={small}>{row.summary}</Text>}
      </View>
      {!!path && <Text style={small}>↗</Text>}
    </Pressable>;
  }

  function section(title: string, color: string, rows: Row[], icon = "●") {
    return <View style={{ gap: full ? 9 : 5, marginBottom: 12 }}>
      <Text style={full ? { ...normal, fontWeight: "600" } : small}>
        <Text style={{ color }}>{icon}  </Text>{title} ({rows.length})</Text>
      {rows.map(renderRow)}
    </View>;
  }
  const message = [error, ...(data?.notices ?? [])].filter(Boolean).join(" · ");
  const synced = data?.synced ? new Date(data.synced).toTimeString().slice(0, 8) : "未同步";
  const pending = extra > 0 && data?.synced && !data.unavailable.includes("now") ? extra : 0;
  const pendingPath = extraTarget ? "agent/" + encodeURIComponent(extraTarget) : null;
  const refreshButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="刷新" disabled={busy} onPress={sync} style={{ padding: 9 }}>
      <Icon name="RefreshCw" size={16} color={busy ? c.accent : c.foregroundMuted} />
    </Pressable>
  );
  const notice = !!message && <Text style={{ ...small, color: c.statusWarning }}>
    {message}</Text>;
  const decisions = section("待我拍板 / 今日死线", c.statusDanger, urgent);
  const machines = section(full ? "机器在途 / 等待中" : "机器在途", c.statusSuccess, running);

  if (full) {
    const wide = width >= 840 && !layout.compact;
    const showChat = chat ?? (wide && width >= 1000);
    const column = { flexGrow: 1, flexShrink: 1, flexBasis: 250, minWidth: 0 };
    return <View onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ flex: 1, backgroundColor: c.surface0, paddingHorizontal: wide ? 24 : 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8,
        paddingVertical: 14, borderBottomWidth: 1, borderColor: c.border }}>
        <View style={{ flexGrow: 1, flexShrink: 1, gap: 4 }}>
          <Text style={{ ...normal, fontSize: theme.fontSize?.xl ?? 20, fontWeight: "600" }}>任务雷达 · 全景</Text>
          <Text numberOfLines={1} style={small}>仅只读 · 变更请对话 {assistant.name}　{synced}</Text>
        </View>
        {pending > 0 && <Pressable disabled={!pendingPath} onPress={() => void openPath(pendingPath)}
          accessibilityRole={pendingPath ? "link" : "text"}
          style={({ pressed }) => ({ backgroundColor: pressed ? c.surface2 : c.surface1,
            paddingHorizontal: 10, paddingVertical: 5, borderRadius: 16 })}>
          <Text style={{ ...small, color: c.statusWarning }}>⚡ {pending} 个未纳管会话待处理{pendingPath ? " ↗" : ""}</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showChat }}
          onPress={() => setChat(!showChat)} style={{ padding: 8, maxWidth: "50%" }}>
          <Text numberOfLines={1} style={small}>{showChat ? "收起" : "对话"} {assistant.name}</Text>
        </Pressable>
        {refreshButton}
      </View>
      {notice}
      <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
        {(!showChat || wide) && <ScrollView style={{ flex: 1, minWidth: 0 }} contentContainerStyle={{ paddingVertical: 18 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: wide ? 18 : 10 }}>
            <View style={column}>{decisions}</View>
            <View style={column}>{machines}</View>
            <View style={column}>
              {section("远距雷达", c.foregroundMuted, far, "🧭")}
              <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => expand(!expanded)}
                style={{ borderTopWidth: 1, borderColor: c.border, paddingVertical: 12 }}>
                <Text style={small}>⚪ 最近刚收尾 ({done.length})　{expanded ? "▴" : "▾"}</Text>
              </Pressable>
              {expanded && <View style={{ gap: 6 }}>{done.map(renderRow)}</View>}
            </View>
          </View>
        </ScrollView>}
        {showChat && <ChatPane width={wide ? width : 0} theme={theme}>
          <AssistantChat assistant={assistant} theme={theme} />
        </ChatPane>}
      </View>
    </View>;
  }

  return <View style={{ width: layout.compact ? "100%" : 366, flexShrink: 1, minHeight: 0,
    backgroundColor: c.surface0, paddingHorizontal: pad }}>
    <View style={{ flexDirection: "row", alignItems: "center",
      borderBottomWidth: 1, borderColor: c.border, paddingVertical: 5 }}>
      <Text style={{ ...normal, flex: 1, fontWeight: "600" }}>任务雷达 · 速览</Text>
      <Pressable accessibilityRole="button" onPress={() => openScreen({ screenId: "overview" })} style={{ padding: 8 }}>
        <Text style={small}>展开 ↗</Text>
      </Pressable>
      {refreshButton}
    </View>
    <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingVertical: 12 }}>
      {notice}
      {decisions}
      {pending > 0 && <Pressable disabled={!pendingPath} onPress={() => void openPath(pendingPath)}
        accessibilityRole={pendingPath ? "link" : "text"} style={{ marginBottom: 12 }}>
        <Text numberOfLines={1} style={small}>⚡ 另有 {pending} 个未纳管会话待处理{pendingPath ? " ↗" : ""}</Text>
      </Pressable>}
      {machines}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => expand(!expanded)}
        style={{ paddingVertical: 7 }}>
        <Text style={small}>🧭 远距雷达 ({far.length})　{expanded ? "▴" : "▾"}</Text>
      </Pressable>
      {expanded && <View style={{ gap: 5 }}>{far.map(renderRow)}</View>}
    </ScrollView>
    <Text style={{ ...small, borderTopWidth: 1, borderColor: c.border, paddingVertical: 10 }}>
      仅只读视图 · 变更请对话 {assistant.name}　{synced}
    </Text>
  </View>;
}
