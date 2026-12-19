import { test } from "node:test";
import assert from "node:assert/strict";
import { changeIntent, readChange, mergeClause, replaceRate, ruleRows, nightRate } from "../src/pages/rule-parse.js";
import { parseRoute } from "../src/routes.js";

const before = "第 11 条　基本工资　原有标准。\n第 7 条　夜餐补助　夜班数 × 15 元。\n模拟配置　分位处理　分项到分。";
const parse = (text, file) => readChange(text, before, "2026-08", file);

test("A 公司口头授权只修订第 7 条，其他文字不动", () => {
  for (const text of ["从9月1日起，A公司原来有夜餐补助的人，每班改发18元。",
      "小规，A 公司从二零二六年九月一日起，原有夜餐补助人员每班改为十八元。"]) {
    assert.equal(changeIntent(text), true);
    const item = parse(text);
    assert.equal(item.index, 1);
    assert.equal(item.kind, "part");
    assert.equal(item.scope, "原有夜餐补助资格人员");
    assert.equal(item.effectiveDate, "2026-09-01");
    assert.equal(mergeClause(item.lines,item.index,replaceRate(item.lines[item.index],item.rate)), before.replace("15 元","18 元"));
  }
  assert.equal(changeIntent("帮我算一下 A 公司 8 月工资"), false);
  assert.equal(changeIntent("按原规则计算工资"), false);
});

test("需要确认的日期、范围和金额留空，后续答复以更正信息为准", () => {
  const ask = "夜餐补助从下个月起改为 18 元";
  assert.equal(parse(ask).effectiveDate, "");
  assert.equal(parse(ask).scope, "");
  assert.equal(parse("从2月30日起，每班改发18元").effectiveDate, "");
  assert.equal(parse(ask + "\n补充答复　9月1日\n补充答复　我指的是10月1日").effectiveDate, "2026-10-01");
  for (const text of ["调整前每班15元","2026年调整通知","正文改为18元，附件每班20元","每月18元"]) {
    assert.equal(nightRate(text), "");
  }
});

test("新制度和调整通知区分整套、局部、待确认，表格按调整后列取值并带行号", () => {
  assert.equal(parse("完整新版制度",true).kind, "full");
  assert.equal(parse("夜餐补助每班18元",true).kind, "");
  const notice = parse("夜餐补助调整通知，原享受夜餐补助的人员，由15元调整为18元，其他条款不变。", true);
  assert.equal(notice.kind,"part");
  assert.equal(notice.rate,"18");
  const rows = ruleRows("标准", [["A 公司"],["条款","调整后单价","调整前单价"],["夜餐补助","每班18元","每班15元"]]);
  assert.equal(rows.at(-1).newRate,"18");
  assert.equal(rows.at(-1).place,"标准 · 第 3 行");
});

test("现有演示公司仅向小规开放规则工位", () => {
  const projects = {A:{}};
  assert.deepEqual(parseRoute("#setup/A/1",projects), {page:"setup",code:"A",role:1});
  assert.deepEqual(parseRoute("#setup/A/0",projects), {page:"board"});
});
