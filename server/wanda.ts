import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { Item, Snapshot } from "../shared/radar";

type Topic = "now" | "assistant-radar";
const envelope = z.object({
  kind: z.literal("ok"), exists: z.boolean(), truncated: z.boolean(),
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
    .replace(/[（(]\s*(?:wks_[a-z0-9]+|(?:agent(?:Id)?[ :=]*)?[a-f0-9]{8}\b)(?:\s*·\s*[^（）()；;，]+)?\s*[）)]/gi, "")
    .replace(/(?:源码|参见|见|参考)?\s*([^\s，。、；;：:（）()·,]+)/gu, (original, token: string) =>
      /^(?:[.~]?\/|[^/]+\/[^/]+\/[^/])|\.(?:md|tsx?|py|json|ya?ml|sh)$/i.test(token) ? "" : original)
    .replace(/(?:agent(?:Id)?[ :=]*)?(?:wks_[a-z0-9]+|\b(?!20\d{6}\b)[a-f0-9]{8}\b)/gi, "")
    .replace(/[（(][\s·]*[）)]/g, "").replace(/\s+([，。、；）])/g, "$1")
    .replace(/[，、·]{2,}/g, "，").replace(/^[，。、·\s]+/, "").replace(/\s+/g, " ").trim();
}

function parse(line: string, section: Item["section"], now: number): Item {
  const clean = line.replace(/[`*]/g, "").replace(/https?:\/\/[^\s）;；，。]+/g, "").trim();
  const bold = line.match(/^\*\*(.+?)\*\*/)?.[1];
  const [head, detail = ""] = clean.split(/(?:：|: +)(.*)/, 2);
  const title = bold ?? head.replace(/ *[（(](?:until |wks_|[a-f0-9]{8}\b)[^）)]*[）)]。?$/i, "");
  // A heartbeat ID can precede the agent it wakes. Exclude heartbeat IDs and compact dates.
  const pointers = clean.replace(/Heartbeat +[a-f0-9]{8}\b/gi, "").replace(/\b20\d{6}\b/g, "");
  // A trailing workspace/agent pair owns the row, even if the prose mentions older IDs.
  const pair = Array.from(clean.matchAll(/(wks_[a-z0-9]+)\s*·\s*([a-f0-9]{8})\b/g)).at(-1);
  const pairedAgent = pair && !/^20\d{6}$/.test(pair[2]) ? pair[2] : undefined;
  const agentId = pairedAgent ?? pointers.match(/(?:唤醒|总控|agent(?:Id)?|wks_[a-z0-9]+)[ :：=（(·]*(\b[a-f0-9]{8}\b)/i)?.[1]
    ?? pointers.match(/\b[a-f0-9]{8}\b/i)?.[0];
  return {
    section, title: title.slice(0, 52), summary: progress(detail),
    workspaceId: pair?.[1] ?? clean.match(/wks_[a-z0-9]+/)?.[0], agentId: agentId?.toLowerCase(),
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
    if (parts.length > 1 && parts.every(part => /wks_[a-z0-9]+/.test(part))) {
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

function failure(error: unknown) {
  const e = error as { code?: unknown; killed?: boolean };
  if (e?.code === "ENOENT") return ["ENOENT", "找不到 wanda 命令"];
  if (e?.code === "ETIMEDOUT" || e?.killed) return ["ETIMEDOUT", "读取超时"];
  if (e?.code === "EACCES") return ["EACCES", "无权执行 wanda"];
  if (typeof e?.code === "number") return ["EXIT_" + e.code, "wanda 命令执行失败"];
  return ["INVALID_RESPONSE", "读取失败或返回格式异常"];
}

export async function readRadar(read = wanda, now = Date.now()) {
  const date = new Date(now);
  const daemonDate = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(n => String(n).padStart(2, "0")).join("-");
  const snapshot: Snapshot = { items: [], synced: now, daemonDate, unavailable: [], notices: [] };
  const versions: string[] = [];
  for (const topic of ["now", "assistant-radar"] as const) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const data = envelope.parse(JSON.parse(await read(topic)));
        if (data.topic !== topic) throw Error();
        if (data.exists) {
          snapshot.items.push(...items(data.text, topic, now));
          if (data.truncated) snapshot.notices.push(topic + " 内容较长已截断");
        }
        versions.push(data.exists ? data.version : "missing");
        break;
      } catch (error) {
        const [code, reason] = failure(error);
        // Never log the original error, which may include stderr, paths or memory.
        console.error("[radar]", topic, code);
        if (!attempt && code !== "ENOENT" && code !== "EACCES") {
          await new Promise(resolve => setTimeout(resolve, 100));
          continue;
        }
        versions.push("");
        snapshot.unavailable.push(topic);
        snapshot.notices.push(topic + "：" + reason);
        break;
      }
    }
  }
  const key = JSON.stringify([versions, daemonDate, snapshot.notices, snapshot.items.map(i => i.due)]);
  return { key, snapshot };
}
