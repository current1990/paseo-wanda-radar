import type { PluginAgentSnapshot } from "@getpaseo/plugin";

// Paseo excludes archived agents from useAgents. Raw records may also carry archivedAt.
type Agent = Pick<PluginAgentSnapshot, "id" | "workspaceId" | "provider" | "updatedAt" |
  "lastActivityAt" | "background" | "parentAgentId" | "labels"> & { archivedAt?: string | null };

const activity = (a: Agent) => Math.max(Date.parse(a.updatedAt), Date.parse(a.lastActivityAt));
export const assistantName = (name?: string | null) => name?.trim() || "主助理";

export function assistantQuery(names: ReadonlyMap<string, string>, preference = "") {
  const target = preference.trim().toLowerCase();
  function rank(agent: Agent) {
    const name = names.get(agent.workspaceId)?.trim().toLowerCase();
    if (name === undefined) return 0;
    if (target) return name === target ? 1 : 0;
    if (/wanda/i.test(agent.provider)) return 2;
    return /^(cc|assistant|wanda)$/.test(name) ? 1 : 0;
  }
  return {
    where: (a: Agent) => !a.archivedAt && !a.background && !a.parentAgentId &&
      !a.labels?.["paseo.parent-agent-id"] && rank(a) > 0,
    orderBy: (a: Agent, b: Agent) => rank(b) - rank(a) || activity(b) - activity(a),
  };
}
