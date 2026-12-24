import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { Item, Snapshot } from "../shared/radar";

type Topic = "now" | "assistant-radar";
const envelope = z.object({
  kind: z.literal("ok"), exists: z.literal(true), truncated: z.literal(false),
  topic: z.string(), text: z.string(), version: z.string().min(1),
});

async function wanda(topic: Topic) {
  const args = ["memory", "read", "--topic", topic, "--json"];
  return (await promisify(execFile)("wanda", args, {
    timeout: 2000, killSignal: "SIGKILL", maxBuffer: 256 * 1024,
  })).stdout;
}

function timing(line: string, now: number) {
  const until = line.match(/\buntil\s+(\d{4}-\d\d-\d\d)(?: +(\d\d:\d\d))?/i);
  if (!until) return { time: line.match(/\b\d\d:\d\d\b/)?.[0], due: false };
  const date = until[1];
  const clock = until[2] ?? line.split(date + " ")[1]?.match(/^\d\d:\d\d/)?.[0];
  const deadline = Date.parse(date + "T" + (clock ?? "23:59:59.999"));
  return { time: date + (clock ? " " + clock : ""), due: deadline <= now + 86400000 };
}

// Strip display noise only after extracting navigation and timing from the original line.
function progress(summary: string) {
  return summary
    .replace(/[（(][^()（）]*(?:wks_|\b[a-f0-9]{8}\b|\.md\b|[a-z_.-][\w.-]*\/[\w.-]+|[\w-]{32})[^()（）]*[）)]/gi, "")
    .replace(/(?:源码|参见|见|参考)?\s*(?:(?:[a-z_.-][\w.-]*\/)[^\s，。；（）()]+|[\w.-]+\.md\b)/gi, "")
    .replace(/(?:agent(?:Id)?[ :=]*)?(?:wks_[a-z0-9]+|\b[a-f0-9]{8}\b)/gi, "")
    .replace(/[（(]\s*[）)]/g, "").replace(/\s+([，。、；）])/g, "$1")
    .replace(/[，、·]{2,}/g, "，").replace(/^[，。、·\s]+|[；;].*$/g, "").replace(/\s+/g, " ").trim();
}

function parse(line: string, section: Item["section"], now: number): Item {
  const clean = line.replace(/[`*]/g, "").replace(/https?:\/\/[^\s）]+/g, "").trim();
  const bold = line.match(/^\*\*(.+?)\*\*/)?.[1];
  const [head, ...body] = clean.split(/：|: +/);
  const detail = body.join(" ").trim();
  const generic = /open thread|time-sensitive follow-up/i.test(head) && detail;
  const subject = detail.replace(/^20\d{6} +/, "").split(/[，。；—（]/)[0];
  const title = bold ?? (generic ? subject : head.replace(/ *[（(].*?[）)]。?$/, ""));
  const summary = generic ? detail.slice(detail.indexOf(subject) + subject.length).replace(/^[，—]+/, "") : detail;
  // A heartbeat ID can precede the agent it wakes. Exclude heartbeat IDs and compact dates.
  const pointers = clean.replace(/Heartbeat +[a-f0-9]{8}\b/gi, "").replace(/\b20\d{6}\b/g, "");
  const agentId = pointers.match(/(?:唤醒|总控|agent(?:Id)?|wks_[a-z0-9]+)[ :：=（(·]*(\b[a-f0-9]{8}\b)/i)?.[1]
    ?? pointers.match(/\b[a-f0-9]{8}\b/i)?.[0];
  return {
    section, title: title.slice(0, 52), summary: progress(summary).slice(0, 100),
    workspaceId: clean.match(/wks_[a-z0-9]+/)?.[0], agentId: agentId?.toLowerCase(),
    pr: clean.match(/PR\s*#\d+/i)?.[0], ...timing(clean, now),
    warning: /异常|限额|失败|报错/.test(clean),
  };
}

export function items(text: string, topic: Topic, now: number) {
  const rows: Item[] = [];
  let section: Item["section"] | undefined = topic === "now" ? undefined : "radar";
  for (const line of text.split(/\r?\n/)) {
    if (topic === "now" && /^## /.test(line)) {
      section = /^## (?:Running|In Progress|进行中)/i.test(line) ? "running"
        : /^## (?:Handed Off\b|Waiting on\b|待我|待处理)/i.test(line) ? "handed"
        : /^## (?:Just Completed|Completed|Done|最近完成)/i.test(line) ? "done" : undefined;
    }
    const bullet = line.match(/^[-*+] +(.+)/)?.[1];
    if (!section || !bullet) continue;
    const row = parse(bullet, section, now);
    const parts = bullet.split(/、(?=[^、]*wks_)/);
    if ((bullet.match(/wks_/g)?.length ?? 0) > 1 && parts.length > 1) {
      for (const part of parts) rows.push(parse(part.replace(/^\*\*.*?\*\*：/, ""), section, now));
    } else rows.push(row);
  }
  // An active item may reuse a workspace pointer recorded in Just Completed.
  for (const row of rows) {
    if (!row.workspaceId && row.agentId)
      row.workspaceId = rows.find(i => i.agentId === row.agentId && i.workspaceId)?.workspaceId;
  }
  return rows;
}

export async function readRadar(read = wanda, now = Date.now()) {
  const topics = ["now", "assistant-radar"] as const;
  async function load(topic: Topic) {
    try {
      const data = envelope.parse(JSON.parse(await read(topic)));
      if (data.topic === topic) return { version: data.version, rows: items(data.text, topic, now) };
    } catch { /* Never expose CLI output or memory in errors. */ }
    return { version: "", rows: [] };
  }
  const results: Awaited<ReturnType<typeof load>>[] = [];
  for (const topic of topics) {
    let result = await load(topic);
    if (!result.version) {
      await new Promise(resolve => setTimeout(resolve, 100));
      result = await load(topic);
    }
    results.push(result);
  }
  const snapshot: Snapshot = {
    items: results.flatMap(r => r.rows), synced: now,
    unavailable: topics.filter((_, i) => !results[i].version),
  };
  // A deadline can cross the 24-hour boundary without either version changing.
  const key = JSON.stringify([...results.map(r => r.version), snapshot.items.map(i => i.due)]);
  return { key, snapshot };
}
