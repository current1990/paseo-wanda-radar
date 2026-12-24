import { defineSettings } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsInput, SettingsRow } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { z } from "zod";

export const preferences = defineSettings({
  id: "assistant", scope: "device", version: 1,
  schema: z.object({ assistantWorkspace: z.string().default("") }),
});

export function AssistantSettings() {
  const state = useSettings(preferences);
  const [draft, setDraft] = useState<string>();
  if (state.status !== "ready") return <SettingsRow label="主助理工作区"
    hint={state.status === "loading" ? "加载中…" : state.error} />;
  const value = state.values.assistantWorkspace;
  const name = (draft ?? value).trim();
  return <SettingsCard>
    <SettingsInput key={state.revision} label="主助理工作区" initialValue={value}
      hint="留空自动识别。指定后仅匹配此名称。" placeholder="自动识别"
      onChangeText={setDraft} disabled={state.saving} error={state.saveError} />
    <SettingsAction label="仅此设备" actionLabel="保存" disabled={state.saving || name === value}
      onPress={() => void state.save({ assistantWorkspace: name }, state.revision)} />
  </SettingsCard>;
}
