import assert from "node:assert/strict";
import test from "node:test";
import { monthlyView, openMonthlyView } from "../src/monthly-intent.js";

const rows = [
  { code: "A", name: "A 公司" },
  { code: "B", name: "B 公司" },
  { code: "M04", name: "客户公司 04" },
];
const view = (input, active="A") => monthlyView(input, active, rows);

test("the office and sidebar both open company sheets without starting payroll",()=>{
  const calls = [];
  const office = {
    company(...args){ calls.push(args); },
    changePeriod(period){ calls.push(period); }
  };
  const docs = {list:()=>[{key:"meals"},{key:"salary"}]};
  for (const q of ["阿岚，打开 A 公司工作台", "查看用餐表", "给我看看Ａ公司九月工资明细", "打开A公司薪资规则", "查看客户公司04的员工档案"])
    openMonthlyView(view(q),office,docs);
  assert.deepEqual(calls,[
    ["A","payroll",undefined], ["A","payroll",{key:"meals"}],
    "2026-09", ["A","payroll",{key:"salary"}], ["A","rules",undefined], ["M04","people",undefined]
  ]);
  assert.equal(view("查看 B 公司考勤表").code,"B");
  assert.equal(view("查看 B 公司考勤表").key,"attendance");
  assert.equal(view("打开A公司算薪工作台").section,"payroll");
  assert.equal(view("打开A公司的薪资核算").key,undefined);
  assert.equal(monthlyView("查看 A 公司上个月的工资", "A", [{...rows[0],month:"2026-09"}]).period,"2026-08");
});

test("a read command with a missing source or ambiguous scope never opens the current company's sheet",()=>{
  for (const q of ["查看D公司考勤表","打开A、B公司工作台","查看B公司9月工资明细","不要打开A公司薪资规则"])
    assert.ok(view(q).text,q);
  assert.ok(monthlyView("查看工资表",undefined,rows).text);
  assert.ok(openMonthlyView(view("查看 B 公司用餐表"),{}, {list:()=>[]}).text);
});

test("explicit work, changes and specific record inquiries remain with existing handlers",()=>{
  for (const q of ["帮我算一下 A 公司 8 月工资","帮我算 A、B、C 三家公司的 8 月工资","查看 A 公司批量算薪进度","打开小规，修改 A 公司夜班补贴为每班18元","查看 A-002 工资明细","核对识别结果","打开原始资料原图","打开 A 公司文件柜"])
    assert.equal(view(q),undefined,q);
});
