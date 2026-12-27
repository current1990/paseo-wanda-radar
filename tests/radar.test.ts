import { test } from "node:test";
import assert from "node:assert/strict";
import { items, readRadar } from "../server/wanda";
import { badge, destination, displayTime, extraAttentionKind, isInternalPluginPath, match, project, sidebarState, type AttentionCandidate } from "../client/model";
import { refresh, watch, type Item } from "../shared/radar";

const now = new Date(2026, 11, 23, 12, 59).getTime();
const running = "## Running / Waiting\n- **PR #42 03:35 自动复审**：Heartbeat `1111aaaa`，到点唤醒 `2222bbbb`";
const text = [
  "# Now", "- ignored", running, "## Handed Off to Alex",
  "- **测试报告**：`wks_abc123`（`3333cccc` · 只读），待审阅。",
  "- **挂起线**：文档（`wks_a` · `4444dddd`）、报告（`wks_b` · `5555eeee`）。",
  "## Just Completed (2026-12-22)", "- **已上线**：总控 `6666ffff`（`wks_x`）",
].join("\n");
const radar = "- `project` time-sensitive follow-up (2026-12-22 · until 2026-12-24): 20261222 优惠码倒计时至北京时间 `2026-12-24 12:59`，到期前复查。";
function json(topic: string, content = topic === "now" ? text : radar) {
  return JSON.stringify({ kind: "ok", text: content, bytes: Buffer.byteLength(content), limit: 16384,
    percent: 3, truncated: false, exists: true, version: "a".repeat(64), topic });
}
const rows = items(text, "now", now);
const [run, hand, , , done] = rows;
const live = { id: "2222bbbb-abcd" };
const extra = { id: "87654321-abcd" };

test("Wanda JSON envelopes and both wire contracts", async () => {
  const { snapshot } = await readRadar(async t => json(t), now);
  assert.deepEqual(snapshot.unavailable, []);
  assert.equal(snapshot.items.length, 6);
  assert.ok(watch.event.safeParse(snapshot).success);
  assert.ok(refresh.output.safeParse(snapshot).success);
  assert.equal(snapshot.items.at(-1)?.time, "2026-12-24 12:59");
  assert.equal(snapshot.items.at(-1)?.agentId, undefined);
  assert.equal(refresh.input.safeParse({ topic: "other" }).success, false);
});
test("heartbeat is not the agent and PR/time survive", () => {
  assert.deepEqual([run.agentId, run.pr, run.time], ["2222bbbb", "PR #42", "03:35"]);
  assert.deepEqual([hand.title, hand.summary, hand.workspaceId, hand.agentId],
    ["测试报告", "待审阅。", "wks_abc123", "3333cccc"]);
});
test("multiple workspace pairs and dated completed heading", () => {
  assert.deepEqual(rows.slice(2).map(r => [r.title, r.workspaceId, r.section]),
    [["文档", "wks_a", "handed"], ["报告", "wks_b", "handed"], ["已上线", "wks_x", "done"]]);
});
test("inclusive 24h, expired, day end and later dates", () => {
  const due = (date: string) => items("- reminder (until " + date + ")", "assistant-radar", now)[0].due;
  assert.equal(due("2026-12-24 12:59"), true);
  assert.equal(due("2026-12-24 13:00"), false);
  assert.equal(due("2026-12-20"), true);
  assert.equal(due("2026-12-23"), true);
  assert.equal(due("2026-12-24"), false);
});
test("same versions deduplicate until deadline crosses threshold", async () => {
  const read = async (t: string) => json(t);
  const first = await readRadar(read, now - 1);
  assert.equal(first.key, (await readRadar(read, now - 1000)).key);
  assert.notEqual(first.key, (await readRadar(read, now)).key);
  assert.notEqual(first.key, (await readRadar(async t => json(t).replace("a".repeat(64), "b".repeat(64)), now - 1)).key);
});
test("CLI rejection, malformed or wrong topic degrade independently", async t => {
  t.mock.method(console, "error", () => {});
  for (const invalid of ["{", json("now"), ""]) {
    const { snapshot } = await readRadar(async t => {
      if (t === "now") return json(t);
      if (!invalid) throw Error("ENOENT");
      return invalid;
    }, now);
    assert.deepEqual(snapshot.unavailable, ["assistant-radar"]);
    assert.deepEqual(snapshot.items, rows);
  }
  assert.deepEqual((await readRadar(async () => "bad")).snapshot.items, []);
});
test("no pointer, stale or ambiguous prefixes do not resolve", () => {
  assert.equal(match(hand, [live]), undefined);
  assert.equal(match(run, [live, { id: "2222bbbb-other" }]), undefined);
  assert.equal(match(run, [live]), live.id);
  assert.equal(match(items(radar, "assistant-radar", now)[0], [live]), undefined);
});
test("attention and error promote only running items, completed suppresses extra", () => {
  const completed = { id: "6666ffff-1234" };
  const refs = [completed, live, extra];
  for (const attention of [true, false]) {
    const view = project(rows, refs, attention ? refs : [completed, extra], attention ? [] : [live]);
    assert.equal(view.extra, 1);
    assert.equal(view.running.length, 0);
    assert.equal(view.urgent.filter(r => r.alert).length, 1);
    assert.ok(!view.urgent.some(r => r.section === "done"));
  }
});
test("distant radar stays collapsed separately and due comes first", () => {
  const list = items(radar + "\n- Personal study", "assistant-radar", now);
  const view = project([...rows, ...list], [], [], []);
  assert.ok(view.urgent[0].due);
  assert.equal(view.far.length, 1);
  assert.equal(view.running.length, 1);
});
test("badge priority, warnings, absent and Unicode truncation", () => {
  assert.equal(badge([done], []), null);
  assert.equal(badge([], []), null);
  assert.equal(badge([run], [])?.tone, "success");
  assert.equal(badge([run, hand], [])?.tone, "danger");
  assert.equal(badge([run, hand], [live])?.tone, "warning");
  for (const patch of [{ due: true }, { warning: true }]) {
    assert.equal(badge([{ ...hand, ...patch }], [])?.tone, "warning");
  }
  const long: Item = { ...hand, summary: "报告📌".repeat(12) };
  const label = badge([long], [])!.label;
  assert.equal(Array.from(label).length, 20);
  assert.ok(label.endsWith("…"));
});
test("workspace-only entry resolves only an unambiguous session", () => {
  const item = { ...run, workspaceId: "wks_1", agentId: undefined };
  const ref = { ...live, workspaceId: "wks_1" };
  assert.equal(project([item], [ref], [ref], []).urgent.length, 1);
  assert.equal(match(item, [ref, { ...extra, workspaceId: "wks_1" }]), undefined);
});
test("transient CLI failure retries once and reads are serialized", async t => {
  t.mock.method(console, "error", () => {});
  const calls: string[] = [];
  const result = await readRadar(async t => {
    calls.push(t);
    if (calls.length === 1) throw Error("busy");
    return json(t);
  }, now);
  assert.deepEqual(calls, ["now", "now", "assistant-radar"]);
  assert.deepEqual(result.snapshot.unavailable, []);
});

test("progress strips machine references before clipping and preserves navigation", () => {
  const path = "docs/rfcs/" + "long-name-".repeat(15) + ".md";
  const [row] = items("## Handed Off to Alex\n- **示例 RFC12**：正式 RFC 已生成 " +
    path + "（503 行，未提交），待审阅（wks_abc123 · 3333cccc · provider/model）。", "now", now);
  assert.equal(row.summary, "正式 RFC 已生成（503 行，未提交），待审阅。");
  assert.match(badge([row], [])!.label, /^待审 · 正式 RFC 已生成/);
  assert.equal(row.workspaceId, "wks_abc123");
  assert.equal(match(row, [{ id: "3333cccc-test" }]), "3333cccc-test");
});
test("badge and subtitle omit references and title", () => {
  const [row] = items("## Handed Off to Alex\n- **工作区标题**：报告完成，见 plan.md，等反馈（见 report.md）。", "now", now);
  assert.equal(row.summary, "报告完成，等反馈。");
  assert.equal(badge([row], [])?.label, "待拍板 · 报告完成，等反馈");
  const [other] = items("## Running / Waiting\n- **标题**：源码 sample-repo/src/project，测试通过（wks_zzz · 1234abcd）。", "now", now);
  assert.equal(other.summary, "测试通过。");
  assert.equal(badge([other], [])?.label, "进行中 · 测试通过");
});
test("pending verbs and empty summaries never repeat the title or status", () => {
  for (const status of ["待审", "待验收", "待拍板"]) {
    assert.equal(badge([{ ...hand, summary: status + "，已部署。" }], [])?.label, status + " · 已部署");
  }
  assert.equal(badge([hand], [])?.label, "待审");
  assert.equal(badge([{ ...hand, summary: "" }], [])?.label, "待拍板");
  assert.equal(badge([{ ...run, summary: "等待 Codex 复审，0 意见自动合并。" }], [])?.label,
    "进行中 · 等待 Codex 复审，0…");
});
test("daemon date controls compact deadline stamps across midnight and year end", () => {
  const [row] = items(radar, "assistant-radar", now);
  assert.equal(displayTime(row, "2026-12-24"), "12:59");
  assert.equal(displayTime(row, "2026-12-23"), "12-24 12:59");
  assert.equal(displayTime(row, "2027-01-01"), "12-24 12:59");
  assert.equal(displayTime({ ...row, time: "2026-12-24" }, "2026-12-24"), "今天");
  assert.equal(displayTime(run), "03:35");
});

test("overview keeps completed rows separate while sharing live promotions and counts", () => {
  const finished = { id: "6666ffff-full" };
  const list = [...rows, ...items(radar + "\n- Later", "assistant-radar", now)];
  const view = project(list, [live, finished, extra], [live, finished, extra], []);
  assert.deepEqual(view.done.map(r => r.target), [finished.id]);
  assert.equal(view.extra, 1);
  assert.equal(view.running.length, 0);
  assert.equal(view.urgent[0].due, true);
  assert.equal(view.urgent.filter(r => r.alert).length, 1);
  assert.equal(view.far.length, 1);
  assert.equal(view.urgent.length + view.far.length + view.done.length, list.length);
});

test("cards prefer a matched agent, fall back to a known workspace and disable stale links", () => {
  const workspace = { id: "wks_x" };
  const finished = { id: "6666ffff-full" };
  const linked = project([done], [finished], [], []).done[0];
  assert.equal(destination(linked, [workspace]), "agent/6666ffff-full");
  const unlinked = project([done], [], [], []).done[0];
  assert.equal(destination(unlinked, [workspace]), "workspace/wks_x");
  assert.equal(destination(unlinked, []), null);
  const schedule = project(items(radar, "assistant-radar", now), [], [], []).urgent[0];
  assert.equal(destination(schedule, [workspace]), null);
});

test("English and Chinese sections support arbitrary handoff names and stop at other headings", () => {
  for (const [section, labels] of Object.entries({
    running: ["Running", "Running / Waiting", "in progress", "进行中"],
    handed: ["Handed Off", "HANDED OFF to Taylor", "Waiting on Sam", "待我拍板", "待处理"],
    done: ["Just Completed", "Completed", "done", "最近完成"],
  })) for (const label of labels) {
    const list = items("## " + label + "\n- **Task**: progress\n## Notes\n- ignored", "now", now);
    assert.deepEqual(list.map(r => r.section), [section], label);
  }
});
test("generic cleanup keeps progress and removes arbitrary paths without changing meaning", () => {
  const [row] = items("## 进行中\n- **测试**：尚未完成，见 docs/build/notes.md，需复核（wks_demo · 1234abcd）。", "now", now);
  assert.equal(row.summary, "尚未完成，需复核。");
  assert.equal(row.workspaceId, "wks_demo");
});
test("progress counts survive removal of metadata", () => {
  const [row] = items("## Running\n- **Tests**: 已通过（12/12）（wks_sample · 1234abcd）。", "now", now);
  assert.equal(row.summary, "已通过（12/12）。");
});

test("technical terms, parenthetical text and both semicolons survive intact", () => {
  const detail = "HTTP/2（CI/CD）；支持 iOS/Android 和 TCP/IP; 等待验收（未提交）";
  const [row] = items("- open thread: " + detail, "assistant-radar", now);
  assert.equal(row.title, "open thread");
  assert.equal(row.summary, detail);
  assert.equal(badge([{ ...run, summary: "复审（未提交）" }], [])?.label, "进行中 · 复审（未提交）");
  assert.equal(badge([{ ...run, summary: "等复审；禁止合并" }], [])?.label, "进行中 · 等复审；禁止合并");
});
test("strip explicit paths, preserve ordinary two-part terms", () => {
  for (const path of ["/opt/tmp", "./local", "~/notes", "repo/src/lib", "readme.md", "config.yaml",
    "x.ts", "src/App.tsx", "a.py", "task.json", "a.yml", "start.sh"]) {
    const [row] = items("- Task: CI/CD " + path + "；保留 team/project", "assistant-radar", now);
    assert.equal(row.summary, "CI/CD；保留 team/project", path);
  }
});
test("missing topics are clean, empty and never retried", async () => {
  const calls: string[] = [];
  const { snapshot } = await readRadar(async topic => {
    calls.push(topic);
    return JSON.stringify({ ...JSON.parse(json(topic)), exists: false, version: "missing" });
  }, now);
  assert.deepEqual(calls, ["now", "assistant-radar"]);
  assert.deepEqual(snapshot.items, []);
  assert.deepEqual(snapshot.notices, []);
  assert.deepEqual(snapshot.unavailable, []);
});
test("truncation preserves usable rows and changes the watch key", async () => {
  const normal = await readRadar(async topic => json(topic), now);
  const partial = await readRadar(async topic => JSON.stringify({
    ...JSON.parse(json(topic)), truncated: topic === "now",
  }), now);
  assert.deepEqual(partial.snapshot.items, normal.snapshot.items);
  assert.deepEqual(partial.snapshot.unavailable, []);
  assert.deepEqual(partial.snapshot.notices, ["now 内容较长已截断"]);
  assert.notEqual(partial.key, normal.key);
});
test("CLI logs and notices contain only safe codes and human-readable reasons", async t => {
  const log = t.mock.method(console, "error", () => {});
  for (const [code, reason] of [["ENOENT", "找不到 wanda 命令"], ["ETIMEDOUT", "读取超时"], [7, "wanda 命令执行失败"]] as const) {
    const { snapshot } = await readRadar(async topic => {
      if (topic === "now") throw Object.assign(Error("/private/path"), { code, stderr: "SECRET" });
      return json(topic);
    }, now);
    assert.deepEqual(snapshot.notices, ["now：" + reason]);
    assert.deepEqual(log.mock.calls.at(-1)?.arguments, ["[radar]", "now", code === 7 ? "EXIT_7" : code]);
    assert.doesNotMatch(JSON.stringify([snapshot, log.mock.calls.map(c => c.arguments)]), /private|SECRET/);
  }
});
test("daemon midnight invalidates unchanged versions, independent of client date", async () => {
  const midnight = new Date(2027, 0, 1).getTime();
  const before = await readRadar(async t => json(t, ""), midnight - 1);
  const after = await readRadar(async t => json(t, ""), midnight);
  assert.equal(before.snapshot.daemonDate, "2026-12-31");
  assert.equal(after.snapshot.daemonDate, "2027-01-01");
  assert.notEqual(before.key, after.key);
  const item = { ...hand, time: "2027-01-01 02:15", due: true };
  assert.equal(displayTime(item, before.snapshot.daemonDate), "01-01 02:15");
  assert.equal(displayTime(item, after.snapshot.daemonDate), "02:15");
});
test("active sidebar row cannot open a second popover", () => {
  let count = 0;
  for (const id of [undefined, "other", "overview"]) {
    const row = sidebarState(id, () => count++);
    assert.equal(row.active, id === "overview");
    row.onPress();
  }
  assert.equal(count, 2);
});

test("standing heartbeats and plugin helpers stay quiet while errors and permissions break through", () => {
  const base: AttentionCandidate = {
    id: "54eb0824-full", workspaceId: "wks_patrol", background: false,
    cwd: "/home/demo/repo", requiresAttention: true, attentionReason: "finished",
    backgroundWork: { count: 1 },
  };
  assert.equal(isInternalPluginPath("/home/demo/.paseo/plugin-data/better-paseo/title-helper"), true);
  assert.equal(isInternalPluginPath("C:\\Users\\demo\\.paseo\\plugin-data\\helper"), true);
  assert.equal(isInternalPluginPath("/home/demo/repo"), false);
  // Standing heartbeat finishing normally is silenced; active waiting shell is kept.
  assert.equal(extraAttentionKind(base, { background: false, waiting: false }), null);
  assert.equal(extraAttentionKind(base, { background: false, waiting: true }), "normal");
  // Error or permission prompt on a standing heartbeat breaks through as critical.
  assert.equal(extraAttentionKind({ ...base, attentionReason: "error" }, { background: false, waiting: false }), "critical");
  assert.equal(extraAttentionKind({ ...base, attentionReason: "permission" }, { background: false, waiting: false }), "critical");
  // Background workspaces and plugin-data helpers are always ignored.
  assert.equal(extraAttentionKind({ ...base, attentionReason: "error" }, { background: true, waiting: false }), null);
  assert.equal(extraAttentionKind({ ...base, cwd: "/home/demo/.paseo/plugin-data/better-paseo/title-helper", attentionReason: "error", backgroundWork: { count: 0 } }, { background: false, waiting: false }), null);
  // Plain unmanaged finished session remains normal.
  assert.equal(extraAttentionKind({ ...base, backgroundWork: { count: 0 } }, { background: false, waiting: false }), "normal");
});

test("project uses filtered extra candidates and exposes first target while keeping managed promotions", () => {
  const patrol = { id: "54eb0824-full" };
  const broken = { id: "9999aaaa-full" };
  const view = project(rows, [live, patrol, broken], [live, patrol, broken], [], [broken]);
  assert.equal(view.running.length, 0);
  assert.equal(view.urgent.filter(r => r.alert).length, 1);
  assert.equal(view.extra, 1);
  assert.equal(view.extraTarget, broken.id);
});

test("the final pointer wins over earlier workspace and agent references", () => {
  for (const detail of ["归档旧工作区 wks_old", "已通知（wks_old · abcdf012）", "整理报告、文档、旧工作区 wks_old"]) {
    const result = items("## Running\n- **清理**：" + detail + "（wks_new · 12345678）", "now", now);
    assert.deepEqual(result.map(i => [i.title, i.workspaceId, i.agentId]), [["清理", "wks_new", "12345678"]]);
  }
  const [fallback] = items("## Running\n- **提醒**：wks_first 和 wks_second", "now", now);
  assert.equal(fallback.workspaceId, "wks_first");
  const [dated] = items("## Running\n- **提醒**：核对日期（wks_demo · 20261224）", "now", now);
  assert.equal(dated.agentId, undefined);
});
