import test from "node:test";
import assert from "node:assert/strict";
import { intent } from "../src/intent.js";

test("the guide's multi-company request and the secretary preset identify the same scope", () => {
  const preset = intent("帮我算 A、B、C 三家公司的 8 月工资");
  const guide = intent("阿岚，把我负责的 A、B、C 三家公司的 8 月工资都算一遍，缺什么一起告诉我。");
  assert.deepEqual(preset.codes, ["A","B","C"]);
  assert.equal(preset.period, "2026-08");
  assert.equal(preset.payroll, true);
  assert.deepEqual(guide, preset);
});

test("cancellations, wrong months, and questions remain read-only", () => {
  for (const input of [
    "A、B、C 三家 8 月工资都算一遍吗？",
    "A、B 两家先别批量算薪",
    "查看 8 月批量算薪进度",
    "A、B、C 三家公司的 9 月工资都算一遍",
    "帮我算 A、B 的 8 月工资要哪些资料，缺什么一起告诉我",
  ]) assert.equal(intent(input).payroll, false, input);
});
