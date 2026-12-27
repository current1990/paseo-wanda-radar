import type { Live } from "./live";
import type { Item } from "../shared/radar";

type Ref = { id: string; workspaceId?: string };
export type AttentionCandidate = {
  id: string;
  workspaceId: string;
  background: boolean;
  cwd: string;
  requiresAttention: boolean;
  attentionReason: "finished" | "error" | "permission" | null;
  backgroundWork: { count: number };
};
export function isInternalPluginPath(cwd: string) {
  return /(?:^|[\\/])\.paseo[\\/]plugin-data(?:[\\/]|$)/.test(cwd);
}
export function extraAttentionKind(
  agent: AttentionCandidate,
  workspace: { background: boolean; waiting: boolean },
): "critical" | "normal" | null {
  if (!agent.requiresAttention || agent.background || workspace.background || isInternalPluginPath(agent.cwd)) {
    return null;
  }
  if (agent.attentionReason === "error" || agent.attentionReason === "permission") return "critical";
  if (agent.backgroundWork.count > 0 && !workspace.waiting) return null;
  return "normal";
}
export function match(row: Item, agents: readonly Ref[]) {
  const hits = agents.filter(a => row.agentId ? a.id.startsWith(row.agentId)
    : !!row.workspaceId && row.workspaceId === a.workspaceId);
  return hits.length === 1 ? hits[0].id : undefined;
}

export function project(
  items: Item[],
  agents: readonly Ref[],
  attention: readonly Ref[],
  errors: readonly Ref[],
  extraCandidates: readonly Ref[] = attention,
) {
  const flagged = new Set([...attention, ...errors].map(a => a.id));
  const managed = new Set<string>();
  const rows = items.map(item => {
    const target = match(item, agents);
    if (target && item.section !== "radar") managed.add(target);
    return { ...item, target, alert: !!target && flagged.has(target) };
  });
  const urgent = rows.filter(i => i.section === "handed" ||
    (i.section === "radar" && i.due) || (i.section === "running" && i.alert));
  const extraList = extraCandidates.filter(a => !managed.has(a.id));
  return {
    urgent: urgent.sort((a, b) => Number(b.due) - Number(a.due)),
    running: rows.filter(i => i.section === "running" && !i.alert),
    far: rows.filter(i => i.section === "radar" && !i.due),
    done: rows.filter(i => i.section === "done"),
    extra: extraList.length,
    extraTarget: extraList[0]?.id,
  };
}
export type Row = ReturnType<typeof project>["urgent"][number];

export function destination(row: Row, workspaces: readonly Ref[]) {
  if (row.target) return "agent/" + encodeURIComponent(row.target);
  const workspace = workspaces.find(w => w.id === row.workspaceId);
  return workspace ? "workspace/" + encodeURIComponent(workspace.id) : null;
}

export function sidebarState(screenId: string | undefined, open: () => void) {
  const active = screenId === "overview";
  return { active, onPress: () => { if (!active) open(); } };
}

export function displayTime(row: Item, daemonDate?: string) {
  if (!row.due || !row.time) return row.time;
  const [date, clock] = row.time.split(" ");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return row.time;
  const today = date === daemonDate;
  return today ? clock ?? "今天" : [date.slice(5), clock].filter(Boolean).join(" ");
}

export function badge(items: Item[], flagged: readonly Ref[]) {
  const active = items.filter(i => i.section !== "done" && i.section !== "radar");
  const warning = active.find(i => i.warning || i.due || match(i, flagged));
  const row = warning ?? active.find(i => i.section === "handed") ?? active[0];
  if (!row) return null;
  const handed = row.section === "handed";
  const summary = row.summary.replace(/[。！？]+$/, "");
  const action = summary.match(/(?:^|[，、·]\s*)(待验收|待审阅?|待拍板|待确认|待处理|待复核|待合并)(?=$|[，、·\s])/);
  const status = action?.[1].replace("待审阅", "待审") ?? (warning ? "⚡" : handed ? "待拍板" : "进行中");
  const detail = (action ? summary.replace(action[0], "") : summary).replace(/^[，、·\s]+|[，、·\s]+$/g, "");
  const label = Array.from(detail ? status + " · " + detail : status);
  return {
    tone: warning ? "warning" as const : handed ? "danger" as const : "success" as const,
    label: label.length > 20 ? label.slice(0, 19).join("") + "…" : label.join(""),
  };
}

const labels = {
  error: { label: "会话异常", tone: "warning" },
  permission: { label: "等待授权", tone: "danger" },
  running: { label: "进行中", tone: "success" },
  background: { label: "进行中 · 后台子任务", tone: "success" },
} as const;

// A normal unread completion belongs in the overview, not the row warning.
export function workspaceBadge(items: Item[], live?: Live) {
  return live ? labels[live] : badge(items, []);
}
