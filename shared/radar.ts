import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

const item = z.object({
  section: z.enum(["running", "handed", "done", "radar"]),
  title: z.string(), summary: z.string(),
  workspaceId: z.string().optional(), agentId: z.string().optional(),
  pr: z.string().optional(), time: z.string().optional(), due: z.boolean(),
  warning: z.boolean(),
});
const snapshot = z.object({
  daemonDate: z.string(), notices: z.array(z.string()),
  items: z.array(item), unavailable: z.array(z.string()), synced: z.number(),
});
export type Item = z.infer<typeof item>;
export type Snapshot = z.infer<typeof snapshot>;
const input = z.object({}).strict();
export const watch = defineSubscription({ name: "radar.watch", input, event: snapshot });
export const refresh = defineRpc({ name: "radar.refresh", input, output: snapshot });
