import assert from "node:assert/strict";
import { test } from "node:test";
import { preferences, savePreference } from "../client/preferences";
import { chatWidth } from "../client/width";

test("default follows 28% of the screen between 420 and 560", () => {
  assert.equal(chatWidth(1000), 420);
  assert.equal(chatWidth(1600), 448);
  assert.equal(chatWidth(1920), 538);
  assert.equal(chatWidth(3200), 560);
});

test("dragging uses cumulative displacement from the press, not the previous move", () => {
  const start = chatWidth(1600);
  assert.deepEqual([-80, -100, 0, 55].map(dx => chatWidth(1600, start, dx)), [528, 548, 448, 393]);
});

test("drag bounds keep both panes visible", () => {
  assert.equal(chatWidth(1200, 480, 500), 340);
  assert.equal(chatWidth(1001, 420, -500), 600);
  assert.equal(chatWidth(2560, 560, -700), 960);
});

test("a narrower window only temporarily clamps the chosen width", () => {
  const preferred = chatWidth(1920, 538, -300);
  assert.equal(chatWidth(1000, preferred), 600);
  assert.equal(chatWidth(1920, preferred), 838);
});


test("device width survives reload and editing the workspace, including legacy preferences", async () => {
  assert.equal(preferences.scope, "device");
  let stored = JSON.stringify({ assistantWorkspace: "Desk" });
  const load = () => preferences.schema.parse(JSON.parse(stored));
  const state = () => ({
    status: "ready" as const, revision: "v1", values: load(), saving: false, saveError: null,
    save: async (values: ReturnType<typeof load>, revision: string) => {
      assert.equal(revision, "v1");
      stored = JSON.stringify(values);
      return true;
    },
    reset: async () => true, reload: async () => {},
  });
  assert.equal(chatWidth(1600, load().chatWidth), 448);
  await savePreference(state(), { chatWidth: 738 });
  assert.equal(load().assistantWorkspace, "Desk");
  await savePreference(state(), { assistantWorkspace: "New" });
  assert.equal(chatWidth(1000, load().chatWidth), 600);
  assert.equal(chatWidth(1920, load().chatWidth), 738);
});
