import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import { useAgents } from "@getpaseo/plugin/client";

type Agent = Pick<PluginAgentSnapshot, "id" | "provider" | "workspaceId" | "parentAgentId" |
  "labels" | "background" | "status" | "requiresAttention" | "attentionReason"> & {
  backgroundWork?: { count: number; runningCount?: number; heartbeatCount?: number };
  archivedAt?: string | null;
};
const parent = (a: Agent) => a.labels["paseo.parent-agent-id"] || a.parentAgentId;
export const isWandaProvider = (provider: string) => provider === "wanda" || /^wanda[-/]/i.test(provider);
export const priority = ["error", "permission", "running", "background"] as const;
export type Live = typeof priority[number];

export function membership(workspaceId: string) {
  return {
    where: (a: Agent) => a.workspaceId === workspaceId && !a.background && !a.archivedAt,
    groupBy: (a: Agent) => !parent(a) || isWandaProvider(a.provider) ? "root" : "linked",
  };
}

type Group = { key: string; items: readonly { id: string }[] };
export function liveGroup(members: readonly Group[]) {
  // A child launched into its own workspace can be that workspace's only root.
  const hasRoot = members.some(g => g.key === "root");
  return (a: Agent): Live | "quiet" => {
    if (a.status === "error" || (a.requiresAttention && a.attentionReason === "error")) return "error";
    if (a.requiresAttention && a.attentionReason === "permission") return "permission";
    const id = parent(a);
    const child = !!id && !isWandaProvider(a.provider) &&
      (hasRoot || members.some(g => g.items.some(item => item.id === id)));
    if (a.status === "running" || a.status === "initializing") return child ? "background" : "running";
    // Paseo 0.22.4 projects runningCount into count. Also accept raw daemon snapshots.
    const work = a.backgroundWork;
    if (work && (work.runningCount ?? (work.count - (work.heartbeatCount ?? 0))) > 0) return "background";
    return "quiet";
  };
}

export function useLive(hostId: string, workspaceId: string) {
  const hosts = [hostId];
  const query = membership(workspaceId);
  const members = useAgents({ hosts, ...query });
  // useAgents returns refs. Group on the snapshot so changes to status trigger a render.
  const groups = useAgents({ hosts, where: query.where, groupBy: liveGroup(members) });
  return priority.find(key => groups.some(g => g.key === key));
}
