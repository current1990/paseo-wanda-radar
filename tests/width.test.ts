import assert from "node:assert/strict";
import { test } from "node:test";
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
