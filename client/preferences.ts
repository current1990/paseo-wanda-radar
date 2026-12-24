import { defineSettings } from "@getpaseo/plugin";
import type { SettingsState } from "@getpaseo/plugin/client";
import { z } from "zod";

export const preferences = defineSettings({
  id: "assistant", scope: "device", version: 1,
  schema: z.object({ assistantWorkspace: z.string().default(""), chatWidth: z.number().int().min(340).max(960).optional() }),
});

export function savePreference(state: SettingsState<typeof preferences.schema>,
  change: Partial<z.infer<typeof preferences.schema>>) {
  if (state.status === "ready") return state.save({ ...state.values, ...change }, state.revision);
}
