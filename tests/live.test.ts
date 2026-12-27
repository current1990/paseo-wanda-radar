import assert from "node:assert/strict";
import { test } from "node:test";
import { isWandaProvider, liveGroup, membership, priority } from "../client/live";
import { project, workspaceBadge } from "../client/model";
import type { Item } from "../shared/radar";

type Agent = Parameters<ReturnType<typeof liveGroup>>[0];
const root: Agent = {
  id: "main", provider: "test", workspaceId: "wks_test", parentAgentId: null, labels: {},
  status: "idle", background: false, requiresAttention: false, attentionReason: null,
};
const child = { ...root, id: "child", labels: { "paseo.parent-agent-id": root.id } };
const row: Item = {
  workspaceId: root.workspaceId, section: "running", title: "示例", summary: "等待复审", due: false, warning: false,
};
function live(...agents: Agent[]) {
  const query = membership(root.workspaceId);
  const visible = agents.filter(query.where);
  const members = visible.map(a => ({ key: query.groupBy(a), items: [a] }));
  const flags = visible.map(liveGroup(members));
  return priority.find(key => flags.includes(key));
}

test("Wanda providers remain roots even with parent metadata", () => {
  for (const provider of ["wanda", "wanda/test", "WANDA/test", "wanda-claude/test", "Wanda-Codex/test"]) {
    const agent = { ...child, provider, status: "running" as const };
    assert.equal(isWandaProvider(provider), true);
    assert.equal(membership(root.workspaceId).groupBy(agent), "root");
    assert.equal(live(root, agent), "running");
  }
  for (const provider of ["wandabot", "other/wanda", "wanda_test"]) assert.equal(isWandaProvider(provider), false);
});

test("error and permission preempt both kinds of work", () => {
  const main = { ...root, status: "running" as const };
  const ask = { ...child, requiresAttention: true, attentionReason: "permission" as const };
  assert.equal(live(main, ask, { ...child, status: "error" }), "error");
  assert.equal(live(main, ask, { ...ask, attentionReason: "error" }), "error");
  assert.equal(live(main, ask), "permission");
  assert.equal(live(main, { ...child, status: "initializing" }), "running");
  assert.equal(live({ ...ask, requiresAttention: false }), undefined);
});

test("local children run in the background but a separate workspace can have a linked root", () => {
  for (const status of ["running", "initializing"] as const) {
    assert.equal(live({ ...root, status }), "running");
    assert.equal(live(root, { ...child, status }), "background");
    assert.equal(live(root, { ...child, labels: {}, parentAgentId: root.id, status }), "background");
    assert.equal(live({ ...child, status }, { ...root, workspaceId: "wks_other" }), "running");
  }
  assert.equal(live(root, { ...child, status: "error", background: true },
    { ...child, status: "running", archivedAt: "archived" }), undefined);
});

test("runningCount takes precedence and heartbeats alone stay quiet", () => {
  for (const backgroundWork of [{ count: 2, runningCount: 0 }, { count: 1, heartbeatCount: 1 }, { count: 0 }]) {
    assert.equal(live({ ...root, backgroundWork }), undefined);
  }
  for (const backgroundWork of [{ count: 1 }, { count: 2, heartbeatCount: 1 }, { count: 0, runningCount: 1 }]) {
    assert.equal(live({ ...root, backgroundWork }), "background");
  }
});

test("live labels override active and inactive rows", () => {
  for (const [state, label, tone] of [
    ["error", "会话异常", "warning"], ["permission", "等待授权", "danger"],
    ["running", "进行中", "success"], ["background", "进行中 · 后台子任务", "success"],
  ] as const) {
    for (const section of ["handed", "running", "done", "radar"] as const) {
      assert.deepEqual(workspaceBadge([{ ...row, section }], state), { label, tone });
    }
  }
});

test("unread finish keeps overview attention without turning the row yellow", () => {
  const finished = { ...root, requiresAttention: true, attentionReason: "finished" as const };
  assert.equal(liveGroup([])(finished), "quiet");
  assert.equal(project([row], [finished], [finished], [], []).urgent.length, 1);
  assert.deepEqual(workspaceBadge([row], live(finished)), { label: "进行中 · 等待复审", tone: "success" });
  assert.deepEqual(workspaceBadge([row, { ...row, section: "handed", summary: "选定版本" }]),
    { label: "待拍板 · 选定版本", tone: "danger" });
  assert.equal(workspaceBadge([{ ...row, section: "done" }, { ...row, section: "radar" }]), null);
  assert.equal(workspaceBadge([{ ...row, due: true }])?.tone, "warning");
});
